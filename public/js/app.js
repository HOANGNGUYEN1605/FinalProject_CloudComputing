// =============================================
//  STATE
// =============================================
let currentUser = null;
let authToken   = localStorage.getItem('vku_auth_token') || null;
let authMode    = 'login';
let allTasks    = [];
let projectsList = [];
let usersList   = [];
let currentProjectFilter = '';
let currentPrioFilter    = 'all';
let searchQuery          = '';
let selectedFile         = null;
const PROJ_COLORS = ['#6366f1','#10b981','#f59e0b','#ef4444','#3b82f6','#8b5cf6','#ec4899','#14b8a6'];

// =============================================
//  INIT
// =============================================
document.addEventListener('DOMContentLoaded', async () => {
  applyTheme();
  startLiveClock();
  fetchWeather();
  await checkLoginStatus();
  await fetchProjects();
  await loadTasks();
  fetchHealthQuiet();
  initGoogleOAuth();
  initChatbot();
  await loadWellnessToday();
  await loadFocusStats();
  renderMyDay();
  loadWeeklyActivityBars();
  if (window.innerWidth <= 768) {
    document.getElementById('mobileMenuBtn').style.display = 'flex';
  }
});

// =============================================
//  THEME
// =============================================
function applyTheme() {
  const saved = localStorage.getItem('theme') || 'light';
  document.documentElement.setAttribute('data-theme', saved);
  document.getElementById('themeToggle').textContent = saved === 'dark' ? '☀️' : '🌙';
}
function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme');
  const next = current === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('theme', next);
  document.getElementById('themeToggle').textContent = next === 'dark' ? '☀️' : '🌙';
}

// =============================================
//  TOAST
// =============================================
function toast(message, type = 'info') {
  const icons = { success: '✅', error: '❌', info: 'ℹ️' };
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.innerHTML = `<span class="toast-icon">${icons[type]}</span><span>${message}</span>`;
  document.getElementById('toast-container').appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

// =============================================
//  CONFIRM DIALOG
// =============================================
function showConfirm(title, message, onOk) {
  document.getElementById('confirmTitle').textContent = title;
  document.getElementById('confirmMessage').textContent = message;
  const btn = document.getElementById('confirmOkBtn');
  btn.onclick = () => { closeModal('confirmModal'); onOk(); };
  openModal('confirmModal');
}

// =============================================
//  MODAL HELPERS
// =============================================
function openModal(id) { document.getElementById(id).style.display = 'flex'; }
function closeModal(id) { document.getElementById(id).style.display = 'none'; }

// Close on backdrop click
document.querySelectorAll('.modal-backdrop').forEach(bd => {
  bd.addEventListener('click', e => { if (e.target === bd) closeModal(bd.id); });
});

// =============================================
//  AUTH
// =============================================
async function checkLoginStatus() {
  if (!authToken) { renderAuthUI(null); return; }
  try {
    const res = await fetch('/api/auth/me', { headers: { Authorization: `Bearer ${authToken}` } });
    if (res.ok) {
      currentUser = await res.json();
      renderAuthUI(currentUser);
      await fetchUsers();
      initChatbot();
      fetchPendingInvitations();
    } else { logout(false); }
  } catch { logout(false); }
}

function renderAuthUI(user) {
  const topbar = document.getElementById('topbarUserArea');
  const sidebarName = document.getElementById('sidebarUserName');
  const sidebarRole = document.getElementById('sidebarUserRole');
  const sidebarAvatar = document.getElementById('sidebarAvatarIcon');
  const sidebarCard = document.getElementById('sidebarUserCard');

  if (user) {
    const initials = user.name.split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2);
    topbar.innerHTML = `
      <div style="display:flex; align-items:center; gap:10px;">
        <div class="user-avatar" style="width:34px; height:34px; font-size:14px;">${initials}</div>
        <span style="font-size:13px; font-weight:600; color:var(--text);">${user.name}</span>
        <button class="btn btn-ghost btn-sm" onclick="logout()">Sign Out</button>
      </div>`;
    sidebarName.textContent = user.name;
    sidebarRole.textContent = user.role === 'admin' ? 'Administrator' : 'Member';
    sidebarAvatar.textContent = initials;
    sidebarCard.onclick = () => {};
  } else {
    topbar.innerHTML = `<button class="btn btn-primary" onclick="openAuthModal()">🔑 Sign In</button>`;
    sidebarName.textContent = 'Not signed in';
    sidebarRole.textContent = 'Click to sign in';
    sidebarAvatar.textContent = '?';
    sidebarCard.onclick = openAuthModal;
  }
}

function logout(showToast = true) {
  localStorage.removeItem('vku_auth_token');
  authToken = null;
  currentUser = null;
  usersList = [];
  allTasks = [];
  projectsList = [];
  pendingInvitationsList = [];
  todayWellness = { waterMl: 0, waterGoalMl: 2000, sleepHours: 0, sleepQuality: '', steps: 0, exerciseMinutes: 0, mood: '', energy: 0, heightCm: 0, weightKg: 0, note: '' };
  focusStatsCache = { todayMinutes: 0, todayCount: 0, weekMinutes: 0, weekCount: 0, recentSessions: [] };
  const invBtn = document.getElementById('invitationsBtn');
  if (invBtn) invBtn.style.display = 'none';
  currentProjectFilter = '';
  document.getElementById('pageTitle').textContent = 'My Day';
  renderSidebarProjects();
  renderKanban();
  updateStats();
  renderWellnessUI();
  renderMyDay();
  renderAuthUI(null);
  initChatbot();
  if (showToast) toast('Successfully signed out', 'info');
}

function setAuthMode(mode) {
  authMode = mode;
  document.getElementById('loginTab').classList.toggle('active', mode === 'login');
  document.getElementById('registerTab').classList.toggle('active', mode === 'register');
  document.getElementById('nameGroup').style.display = mode === 'register' ? 'block' : 'none';
  document.getElementById('authBtnLabel').textContent = mode === 'login' ? 'Sign In' : 'Create Account';
}

function openAuthModal() { setAuthMode('login'); openModal('authModal'); }

async function handleAuthSubmit(e) {
  e.preventDefault();
  const btn = document.getElementById('authSubmitBtn');
  const label = document.getElementById('authBtnLabel');
  btn.disabled = true;
  const originalText = label.textContent;
  label.innerHTML = '<div class="spinner"></div>';

  const email = document.getElementById('authEmail').value;
  const password = document.getElementById('authPassword').value;
  const name = document.getElementById('authName').value;
  const endpoint = authMode === 'login' ? '/api/auth/login' : '/api/auth/register';
  const payload = authMode === 'login' ? { email, password } : { name, email, password };

  try {
    const res = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Operation failed');
    localStorage.setItem('vku_auth_token', data.token);
    authToken = data.token; currentUser = data.user;
    renderAuthUI(currentUser);
    closeModal('authModal');
    document.getElementById('authForm').reset();
    toast(authMode === 'login' ? `Welcome back, ${data.user.name}! 👋` : 'Account registered successfully!', 'success');
    await fetchUsers();
    await fetchProjects();
    await loadTasks();
    await loadWellnessToday();
    await loadFocusStats();
    fetchPendingInvitations();
    initChatbot();
    renderMyDay();
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    btn.disabled = false;
    label.textContent = originalText;
  }
}

// =============================================
//  GOOGLE OAUTH SIGN-IN
// =============================================
let googleClientId = '';

async function initGoogleOAuth() {
  try {
    const res = await fetch('/api/auth/config');
    if (res.ok) {
      const data = await res.json();
      googleClientId = data.googleClientId;
      if (googleClientId) {
        // Chờ Google SDK tải xong nếu cần
        const checkSdk = setInterval(() => {
          if (window.google && window.google.accounts) {
            clearInterval(checkSdk);
            setupGoogleButton();
          }
        }, 300);
        setTimeout(() => clearInterval(checkSdk), 5000);
      }
    }
  } catch (err) {
    console.warn('Lỗi lấy config Google Auth:', err);
  }
}

function setupGoogleButton() {
  try {
    if (!googleClientId || !window.google || !window.google.accounts) return;
    google.accounts.id.initialize({
      client_id: googleClientId,
      callback: handleGoogleCredentialResponse,
      auto_select: false
    });

    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const box = document.getElementById('googleBtnBox');
    if (box) {
      box.innerHTML = '';
      google.accounts.id.renderButton(box, {
        theme: isDark ? 'filled_black' : 'outline',
        size: 'large',
        width: 320,
        text: 'continue_with',
        shape: 'rectangular'
      });
      const fallbackBtn = document.getElementById('googleFallbackBtn');
      if (fallbackBtn) fallbackBtn.style.display = 'none';
    }
  } catch (e) {
    console.warn('Render nút Google Sign-In thất bại, dùng fallback button:', e);
  }
}

async function handleGoogleCredentialResponse(response) {
  if (!response || !response.credential) return;
  toast('Authenticating Google account...', 'info');

  try {
    const res = await fetch('/api/auth/google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: response.credential })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Google sign-in was unsuccessful');

    localStorage.setItem('vku_auth_token', data.token);
    authToken = data.token;
    currentUser = data.user;
    renderAuthUI(currentUser);
    closeModal('authModal');
    toast(`Google sign-in successful! Welcome, ${data.user.name} 🎉`, 'success');
    await fetchUsers();
    await fetchProjects();
    await loadTasks();
    await loadWellnessToday();
    await loadFocusStats();
    fetchPendingInvitations();
    initChatbot();
    renderMyDay();
  } catch (err) {
    toast(err.message, 'error');
  }
}

function promptGoogleSignIn() {
  if (googleClientId && window.google && window.google.accounts) {
    google.accounts.id.prompt();
  } else {
    showConfirm(
      'Activate Google Sign-In',
      'To sign in with your real Gmail account, the system requires "GOOGLE_CLIENT_ID" (free from Google Cloud Console). Would you like to open Google Cloud Console to retrieve your Client ID?',
      () => {
        window.open('https://console.cloud.google.com/apis/credentials', '_blank');
      }
    );
  }
}

// =============================================
//  USERS
// =============================================
async function fetchUsers() {
  if (!authToken) return;
  try {
    const res = await fetch('/api/auth/users', { headers: { Authorization: `Bearer ${authToken}` } });
    if (res.ok) usersList = await res.json();
    updateAssigneeSelect();
  } catch {}
}

function updateAssigneeSelect() {
  handleTaskProjectChange();
}

// Cập nhật danh sách người phân công dựa theo dự án nhóm được chọn
async function handleTaskProjectChange() {
  const projSelect = document.getElementById('taskProject');
  const sel = document.getElementById('taskAssignee');
  const helper = document.getElementById('taskAssigneeHelper');
  if (!sel) return;

  const currentVal = sel.value;
  const projectId = projSelect ? projSelect.value : '';

  sel.innerHTML = '<option value="">(Unassigned)</option>';

  if (!projectId) {
    // Không gán dự án: chỉ hiển thị tài khoản cá nhân của chính mình
    if (currentUser && (currentUser._id || currentUser.id)) {
      const myId = currentUser._id || currentUser.id;
      const myName = currentUser.name || 'Me';
      const myEmail = currentUser.email || '';
      sel.innerHTML += `<option value="${myId}">${escHtml(myName)} (Personal) — ✉️ ${escHtml(myEmail)}</option>`;
    }
    if (helper) helper.textContent = '💡 Personal task: only assignable to yourself.';
  } else {
    // Dự án nhóm: CHỈ hiển thị thành viên của dự án đó (Chủ dự án và thành viên đã thêm)
    try {
      const res = await fetch(`/api/projects/${projectId}/members`, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      let members = [];
      if (res.ok) {
        members = await res.json();
      } else {
        // Fallback từ cache projectsList
        const project = projectsList.find(p => p._id === projectId);
        if (project) {
          if (project.owner) {
            const o = typeof project.owner === 'object' ? project.owner : { _id: project.owner, name: 'Project Owner', email: '' };
            if (o._id) members.push({ ...o, isOwner: true });
          }
          if (project.members && project.members.length > 0) {
            project.members.forEach(m => {
              if (typeof m === 'object' && m._id && !members.some(x => String(x._id) === String(m._id))) {
                members.push({ ...m, isOwner: false });
              }
            });
          }
        }
      }

      if (members.length > 0) {
        members.forEach(m => {
          const roleTitle = m.isOwner ? '👑 (Project Owner)' : '👤 (Member)';
          const emailStr = m.email ? ` — ✉️ ${escHtml(m.email)}` : '';
          sel.innerHTML += `<option value="${m._id}">${escHtml(m.name || 'Member')} ${roleTitle}${emailStr}</option>`;
        });
      }

      const projObj = projectsList.find(p => p._id === projectId);
      const projName = projObj ? projObj.name : 'this project';
      if (helper) helper.textContent = `💡 Only members added to project "${projName}" are suggested.`;
    } catch (e) {
      console.error('Error loading project members:', e);
    }
  }

  if (currentVal && Array.from(sel.options).some(opt => opt.value === currentVal)) {
    sel.value = currentVal;
  }
}

// =============================================
//  PROJECTS & INVITATIONS
// =============================================
let pendingInvitationsList = [];

function getProjectColor(index) { return PROJ_COLORS[index % PROJ_COLORS.length]; }

async function fetchProjects() {
  const toolbar = document.getElementById('sidebarProjects');
  const taskSelect = document.getElementById('taskProject');
  taskSelect.innerHTML = '<option value="">(No Project — Personal Task)</option>';

  if (!authToken) {
    toolbar.innerHTML = '<div style="font-size:12px; color:rgba(255,255,255,0.3); padding:6px 10px;">Sign in to view projects</div>';
    currentProjectFilter = '';
    return;
  }

  try {
    const res = await fetch('/api/projects', { headers: { Authorization: `Bearer ${authToken}` } });
    if (res.ok) {
      const data = await res.json();
      projectsList = data.data || [];
      renderSidebarProjects();
      projectsList.forEach((p, i) => {
        taskSelect.innerHTML += `<option value="${p._id}">${p.name}</option>`;
      });
    }
  } catch {}
  fetchPendingInvitations();
}

function renderSidebarProjects() {
  const container = document.getElementById('sidebarProjects');
  if (projectsList.length === 0) {
    container.innerHTML = '<div style="font-size:12px; color:rgba(255,255,255,0.3); padding:6px 10px;">No projects yet</div>';
    return;
  }
  container.innerHTML = projectsList.map((p, i) => `
    <div class="sidebar-proj-item ${currentProjectFilter === p._id ? 'active' : ''}" onclick="setProjectFilter('${p._id}', '${escHtml(p.name)}')">
      <span class="proj-dot" style="background:${getProjectColor(i)}"></span>
      <span style="flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escHtml(p.name)}</span>
      <span style="font-size:10px; color:rgba(255,255,255,0.4);">👥 ${(p.members || []).length}</span>
    </div>
  `).join('') + `
    <div class="sidebar-proj-item ${currentProjectFilter === '' ? 'active' : ''}" onclick="setProjectFilter('', 'All Tasks')" style="margin-top:4px;">
      <span class="proj-dot" style="background:#94a3b8"></span>
      <span>All Tasks</span>
    </div>`;
}

function setProjectFilter(projectId, name) {
  currentProjectFilter = projectId;
  switchView('kanban', document.getElementById('nav-kanban'));
  document.getElementById('pageTitle').textContent = name || 'All Tasks';
  renderSidebarProjects();
  loadTasks();
}

let newProjectMembers = [];

function initNewProjectModal() {
  newProjectMembers = [];
  renderNewProjectMembers();
  const input = document.getElementById('newProjMemberInput');
  if (input) input.value = '';
}

function renderNewProjectMembers() {
  const container = document.getElementById('newProjMembersList');
  if (!container) return;

  const myName = (currentUser && currentUser.name) ? currentUser.name : 'You';
  const myEmail = (currentUser && currentUser.email) ? currentUser.email : '';

  let html = `
    <span style="display:inline-flex; align-items:center; gap:6px; background:#e0e7ff; color:#3730a3; padding:5px 12px; border-radius:20px; font-size:12px; font-weight:600; border:1px solid #c7d2fe;">
      👑 ${escHtml(myName)} (Project Owner) <span style="font-size:11px; opacity:0.85;">— ✉️ ${escHtml(myEmail)}</span>
    </span>
  `;

  if (newProjectMembers.length === 0) {
    html += `
      <span style="font-size:12px; color:var(--text-muted); align-self:center; margin-left:4px;">
        (No members added yet. Enter Gmail above and click "+ Add")
      </span>
    `;
  } else {
    newProjectMembers.forEach((email, idx) => {
      html += `
        <span style="display:inline-flex; align-items:center; gap:6px; background:#ecfdf5; color:#065f46; border:1px solid #a7f3d0; padding:5px 12px; border-radius:20px; font-size:12px; font-weight:500;">
          👤 ✉️ <b>${escHtml(email)}</b>
          <button type="button" onclick="removeMemberFromNewProj(${idx})" title="Remove member" style="background:none; border:none; cursor:pointer; color:#ef4444; font-weight:bold; font-size:14px; line-height:1; padding:0 2px; margin-left:2px;">✕</button>
        </span>
      `;
    });
  }

  container.innerHTML = html;
}

function handleNewMemberKey(e) {
  if (e.key === 'Enter') {
    e.preventDefault();
    addMemberToNewProjList();
  }
}

function addMemberToNewProjList() {
  const input = document.getElementById('newProjMemberInput');
  if (!input) return;
  const raw = input.value.trim().toLowerCase();
  if (!raw) return;

  const emails = raw.split(/[,;\s]+/).map(s => s.trim().toLowerCase()).filter(s => s.includes('@'));
  if (emails.length === 0) {
    toast('Please enter a valid Gmail / Email address (containing @)', 'error');
    return;
  }

  const myEmail = (currentUser && currentUser.email ? currentUser.email : '').toLowerCase();

  let addedCount = 0;
  emails.forEach(email => {
    if (email === myEmail) {
      toast('You are the Project Owner and already in the list!', 'info');
      return;
    }
    if (newProjectMembers.includes(email)) {
      toast(`Gmail "${email}" is already in the list`, 'warning');
      return;
    }
    newProjectMembers.push(email);
    addedCount++;
  });

  if (addedCount > 0) {
    input.value = '';
    renderNewProjectMembers();
    toast(`Added ${addedCount} member(s) to project list!`, 'success');
  }
}

function removeMemberFromNewProj(index) {
  newProjectMembers.splice(index, 1);
  renderNewProjectMembers();
}

async function openProjectModal() {
  if (!authToken) { toast('Please sign in first', 'error'); openAuthModal(); return; }
  document.getElementById('projectForm').reset();
  initNewProjectModal();
  openModal('projectModal');
}

async function handleCreateProject(e) {
  e.preventDefault();
  const name = document.getElementById('projName').value.trim();
  const description = document.getElementById('projDesc').value.trim();
  const memberEmails = newProjectMembers;

  const btn = document.getElementById('btnSubmitCreateProj');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Creating project...';
  }

  try {
    const res = await fetch('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ name, description, memberEmails })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to create project');
    closeModal('projectModal');
    document.getElementById('projectForm').reset();
    newProjectMembers = [];
    toast(data.message || `Project "${name}" created successfully!`, 'success');
    await fetchProjects();
    fetchPendingInvitations();
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Create Project & Add Members';
    }
  }
}

// ---------------------------------------------
//  LỜI MỜI THAM GIA DỰ ÁN (INVITATIONS)
// ---------------------------------------------
async function fetchPendingInvitations() {
  const btn = document.getElementById('invitationsBtn');
  const badge = document.getElementById('invitationBadge');
  if (!authToken) {
    if (btn) btn.style.display = 'none';
    return;
  }
  try {
    const res = await fetch('/api/projects/invitations/me', {
      headers: { Authorization: `Bearer ${authToken}` }
    });
    if (res.ok) {
      pendingInvitationsList = await res.json();
      if (btn && badge) {
        if (pendingInvitationsList.length > 0) {
          btn.style.display = 'inline-flex';
          badge.textContent = pendingInvitationsList.length;
        } else {
          btn.style.display = 'none';
        }
      }
    }
  } catch (e) {}
}

function openInvitationsModal() {
  renderInvitationsModal();
  openModal('invitationsModal');
}

function renderInvitationsModal() {
  const container = document.getElementById('invitationsListContainer');
  if (!container) return;

  if (pendingInvitationsList.length === 0) {
    container.innerHTML = `
      <div style="text-align:center; padding:36px 20px; color:var(--text-muted);">
        <div style="font-size:36px; margin-bottom:10px;">📭</div>
        <div style="font-weight:600; color:var(--text); margin-bottom:4px;">No pending invitations</div>
        <div style="font-size:12px;">When someone adds your Gmail to a team project, invitations will appear here.</div>
      </div>
    `;
    return;
  }

  container.innerHTML = pendingInvitationsList.map(inv => `
    <div style="padding:14px; background:var(--surface2); border:1px solid var(--border); border-radius:var(--radius); margin-bottom:12px;">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:6px;">
        <div>
          <div style="font-size:15px; font-weight:700; color:var(--text);">📁 ${escHtml(inv.projectName)}</div>
          <div style="font-size:12px; color:var(--text-muted); margin-top:2px;">
            Invited by: <b>${escHtml(inv.invitedBy ? inv.invitedBy.name : 'Project Owner')}</b> 
            (${escHtml(inv.invitedBy ? inv.invitedBy.email : '')})
          </div>
        </div>
        <span style="font-size:11px; background:var(--warning-bg); color:var(--warning); padding:3px 8px; border-radius:999px; font-weight:600;">Pending</span>
      </div>
      ${inv.projectDesc ? `<div style="font-size:12.5px; color:var(--text-secondary); margin:8px 0; background:var(--surface); padding:8px 10px; border-radius:6px; border:1px solid var(--border);">${escHtml(inv.projectDesc)}</div>` : ''}
      <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:10px;">
        <button class="btn btn-ghost btn-sm" onclick="handleDeclineInvite('${inv.projectId}')" style="color:var(--danger);">❌ Decline</button>
        <button class="btn btn-primary btn-sm" onclick="handleAcceptInvite('${inv.projectId}')">✅ Accept & Join</button>
      </div>
    </div>
  `).join('');
}

async function handleAcceptInvite(projectId) {
  try {
    const res = await fetch(`/api/projects/${projectId}/invitations/accept`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` }
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to accept invitation');
    toast(data.message || 'Joined project successfully!', 'success');
    await fetchPendingInvitations();
    renderInvitationsModal();
    if (pendingInvitationsList.length === 0) closeModal('invitationsModal');
    await fetchProjects();
    await loadTasks();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function handleDeclineInvite(projectId) {
  try {
    const res = await fetch(`/api/projects/${projectId}/invitations/decline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` }
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to decline invitation');
    toast(data.message || 'Declined invitation', 'info');
    await fetchPendingInvitations();
    renderInvitationsModal();
    if (pendingInvitationsList.length === 0) closeModal('invitationsModal');
  } catch (err) {
    toast(err.message, 'error');
  }
}

// =============================================
//  TASKS
// =============================================
async function loadTasks() {
  if (!authToken) {
    allTasks = [];
    renderKanban();
    updateStats();
    return;
  }
  let url = '/api/tasks';
  if (currentProjectFilter) url += `?projectId=${currentProjectFilter}`;
  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${authToken}` }
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.error || `HTTP ${res.status}`);
    }
    allTasks = Array.isArray(json) ? json : (json.data || []);
    renderKanban();
    updateStats();
    renderMyDay();
    populatePomoTaskSelect();
    fetchChatReminders();
  } catch (err) {
    console.error('Error loading tasks:', err);
    toast(err.message || 'Unable to load tasks', 'error');
  }
}

function getFilteredTasks() {
  return allTasks.filter(t => {
    const matchSearch = !searchQuery || t.title.toLowerCase().includes(searchQuery) || (t.description || '').toLowerCase().includes(searchQuery);
    const matchPrio   = currentPrioFilter === 'all' || t.priority === currentPrioFilter;
    return matchSearch && matchPrio;
  });
}

function filterBoard() {
  searchQuery = document.getElementById('searchInput').value.toLowerCase();
  renderKanban();
}

function setPrioFilter(prio, el) {
  currentPrioFilter = prio;
  document.querySelectorAll('.chip').forEach(c => c.classList.remove('active'));
  el.classList.add('active');
  renderKanban();
}

function renderKanban() {
  const statuses = ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'];
  const tasks = getFilteredTasks();
  const counts = { TODO: 0, IN_PROGRESS: 0, IN_REVIEW: 0, DONE: 0 };

  // Clear previous column cards
  statuses.forEach(s => {
    const col = document.getElementById(`col-${s}`);
    if (col) col.innerHTML = '';
  });

  // Distribute tasks to columns
  tasks.forEach(task => {
    const status = task.status || (task.completed ? 'DONE' : 'TODO');
    counts[status] = (counts[status] || 0) + 1;
    if (statuses.includes(status)) {
      const col = document.getElementById(`col-${status}`);
      if (col) {
        const card = createTaskCard(task, status);
        col.appendChild(card);
      }
    }
  });

  const total = tasks.length;
  const emptyIcons = { TODO: '📋', IN_PROGRESS: '⚙️', IN_REVIEW: '🔍', DONE: '✅' };
  const emptyTexts = {
    TODO: currentUser ? 'No tasks to do' : 'Sign in to view your tasks',
    IN_PROGRESS: 'No tasks in progress',
    IN_REVIEW: 'No tasks awaiting review',
    DONE: 'No completed tasks yet'
  };

  // Update counters & render empty states
  statuses.forEach(s => {
    const cnt = counts[s] || 0;
    const cntEl = document.getElementById(`cnt-${s}`);
    const fillEl = document.getElementById(`fill-${s}`);
    const col = document.getElementById(`col-${s}`);

    if (cntEl) cntEl.textContent = cnt;
    if (fillEl) fillEl.style.width = total ? `${(cnt / total) * 100}%` : '0%';

    if (cnt === 0 && col) {
      col.innerHTML = `
        <div class="col-empty">
          <div class="col-empty-icon">${emptyIcons[s]}</div>
          <div class="col-empty-text">${emptyTexts[s]}</div>
        </div>
      `;
    }
  });
}

function createTaskCard(task, status) {
  const card = document.createElement('div');
  card.className = 'task-card';

  const isOverdue = task.dueDate && new Date(task.dueDate) < new Date() && status !== 'DONE';
  const dueBadge = task.dueDate
    ? `<span class="due-tag ${isOverdue ? 'overdue' : ''}">📅 ${task.dueDate}</span>`
    : '';

  let assigneeName = '';
  let assigneeEmail = '';
  if (task.assignee) {
    if (typeof task.assignee === 'object') {
      assigneeName = task.assignee.name || '';
      assigneeEmail = task.assignee.email || '';
    } else {
      assigneeName = String(task.assignee);
    }
  }

  const assigneeHtml = (assigneeName || assigneeEmail)
    ? `<div class="task-assignee" title="Assignee: ${escHtml(assigneeName)} (${escHtml(assigneeEmail)})">
        <div class="avatar-xs">${(assigneeName || assigneeEmail).charAt(0).toUpperCase()}</div>
        <div style="min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:130px;">
          <div style="font-weight:600; color:var(--text); font-size:12px; overflow:hidden; text-overflow:ellipsis;">${escHtml(assigneeName || assigneeEmail)}</div>
          ${assigneeEmail ? `<div style="font-size:10px; color:var(--text-muted); font-weight:400; overflow:hidden; text-overflow:ellipsis;">✉️ ${escHtml(assigneeEmail)}</div>` : ''}
        </div>
      </div>`
    : `<div class="task-assignee" style="color:var(--text-muted); font-size:11.5px;">(Unassigned)</div>`;

  const projName = (task.project && typeof task.project === 'object') ? task.project.name : '';
  const projBadge = projName
    ? `<div style="margin-bottom:6px;"><span style="display:inline-flex; align-items:center; gap:4px; font-size:11px; font-weight:700; color:var(--primary); background:var(--primary-bg); border:1px solid var(--primary-light); padding:2px 8px; border-radius:4px;">📁 ${escHtml(projName)}</span></div>`
    : '';

  const attachHtml = (task.attachments || []).length > 0
    ? `<div class="attach-row">${task.attachments.map(a =>
        `<a class="attach-chip" href="${a.fileUrl}" target="_blank">📎 ${escHtml(a.fileName)}</a>`
      ).join('')}</div>`
    : '';

  card.innerHTML = `
    ${projBadge}
    <div class="task-card-header">
      <div class="task-title ${status === 'DONE' ? 'done' : ''}">${escHtml(task.title)}</div>
    </div>
    ${task.description ? `<div class="task-desc">${escHtml(task.description)}</div>` : ''}
    <div class="task-tags">
      <span class="prio-badge prio-${task.priority}">${task.priority}</span>
      ${dueBadge}
    </div>
    ${attachHtml}
    <div class="task-footer">
      ${assigneeHtml}
      <div class="task-actions-row">
        <button class="task-action-btn" onclick="openEditTaskModal(event, '${task._id}')" title="Edit">✏️</button>
        <button class="task-action-btn" onclick="openUploadModal(event, '${task._id}')" title="Attach file">📎</button>
        <button class="task-action-btn del" onclick="confirmDeleteTask(event, '${task._id}', '${escHtml(task.title)}')" title="Delete task">🗑️</button>
      </div>
    </div>`;

  // Click card to edit (not on button clicks)
  card.addEventListener('click', (e) => {
    if (e.target.classList.contains('task-action-btn') || e.target.closest('.task-action-btn') || e.target.closest('a')) return;
    openEditTaskModal(e, task._id);
  });

  return card;
}

function updateStats() {
  const tasks = allTasks;
  const total = tasks.length;
  const done  = tasks.filter(t => t.status === 'DONE').length;
  const prog  = tasks.filter(t => t.status === 'IN_PROGRESS').length;
  const pct   = total ? Math.round((done / total) * 100) : 0;
  const progPct = total ? Math.round((prog / total) * 100) : 0;

  document.getElementById('statTotal').textContent   = total;
  document.getElementById('statProgress').textContent = prog;
  document.getElementById('statDone').textContent    = done;
  document.getElementById('statPct').textContent     = `${pct}%`;
  document.getElementById('progTotal').style.width   = '100%';
  document.getElementById('progProgress').style.width = `${progPct}%`;
  document.getElementById('progDone').style.width    = `${pct}%`;
  document.getElementById('progOverall').style.width = `${pct}%`;
  document.getElementById('progRateText').textContent = `${progPct}%`;
  document.getElementById('doneRateText').textContent = `${pct}%`;
}

// =============================================
//  TASK MODAL (CREATE / EDIT)
// =============================================
async function openTaskModal() {
  if (!authToken) {
    toast('Please sign in before creating a task', 'error');
    openAuthModal();
    return;
  }
  document.getElementById('editTaskId').value = '';
  document.getElementById('taskModalIcon').textContent = '✚';
  document.getElementById('taskModalTitle').textContent = 'Add New Task';
  document.getElementById('taskForm').reset();
  document.getElementById('taskSubmitBtn').textContent = 'Save Task';
  document.getElementById('taskProject').value = currentProjectFilter || '';
  await handleTaskProjectChange();
  openModal('taskModal');
}

async function openEditTaskModal(e, taskId) {
  e.stopPropagation();
  const task = allTasks.find(t => t._id === taskId);
  if (!task) return;

  document.getElementById('editTaskId').value     = task._id;
  document.getElementById('taskModalIcon').textContent = '✏️';
  document.getElementById('taskModalTitle').textContent = 'Edit Task';
  document.getElementById('taskTitle').value      = task.title;
  document.getElementById('taskDesc').value       = task.description || '';
  document.getElementById('taskPriority').value   = task.priority || 'Medium';
  document.getElementById('taskStatus').value     = task.status || 'TODO';
  document.getElementById('taskDueDate').value    = task.dueDate || '';

  const projId = task.project ? (task.project._id || task.project) : '';
  document.getElementById('taskProject').value    = projId;
  await handleTaskProjectChange();

  const assId = task.assignee ? (task.assignee._id || task.assignee) : '';
  document.getElementById('taskAssignee').value   = assId;

  document.getElementById('taskSubmitBtn').textContent = 'Update Task';
  openModal('taskModal');
}

async function handleTaskSubmit(e) {
  e.preventDefault();
  const id    = document.getElementById('editTaskId').value;
  const isEdit = !!id;
  const btn   = document.getElementById('taskSubmitBtn');
  btn.disabled = true;
  btn.innerHTML = '<div class="spinner"></div>';

  const payload = {
    title:       document.getElementById('taskTitle').value,
    description: document.getElementById('taskDesc').value,
    priority:    document.getElementById('taskPriority').value,
    status:      document.getElementById('taskStatus').value,
    dueDate:     document.getElementById('taskDueDate').value,
    projectId:   document.getElementById('taskProject').value || null,
    assigneeId:  document.getElementById('taskAssignee').value || null,
  };

  try {
    const headers = { 'Content-Type': 'application/json' };
    if (authToken) headers.Authorization = `Bearer ${authToken}`;

    const res = await fetch(isEdit ? `/api/tasks/${id}` : '/api/tasks', {
      method: isEdit ? 'PUT' : 'POST',
      headers,
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);

    closeModal('taskModal');
    toast(isEdit ? 'Task updated successfully!' : 'New task created successfully!', 'success');
    await loadTasks();
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = isEdit ? 'Update Task' : 'Save Task';
  }
}

function confirmDeleteTask(e, id, title) {
  e.stopPropagation();
  showConfirm('Delete Task', `Are you sure you want to delete task "${title}"? This action cannot be undone.`, async () => {
    try {
      const headers = authToken ? { Authorization: `Bearer ${authToken}` } : {};
      const res = await fetch(`/api/tasks/${id}`, { method: 'DELETE', headers });
      if (!res.ok) throw new Error('Failed to delete task');
      toast('Task deleted successfully!', 'success');
      await loadTasks();
    } catch (err) { toast(err.message, 'error'); }
  });
}

// =============================================
//  UPLOAD
// =============================================
function openUploadModal(e, taskId) {
  e.stopPropagation();
  document.getElementById('uploadTaskId').value = taskId;
  clearSelectedFile();
  openModal('uploadModal');
}

function handleFileSelected(input) {
  const file = input.files[0];
  if (!file) return;
  selectedFile = file;
  document.getElementById('selectedFileInfo').style.display = 'block';
  document.getElementById('selectedFileName').textContent = file.name;
  document.getElementById('selectedFileSize').textContent = `${(file.size / 1024).toFixed(1)} KB`;
  document.getElementById('uploadSubmitBtn').disabled = false;
  const dz = document.getElementById('dropZone');
  dz.innerHTML = `<div style="font-size:28px">✅</div><p style="color:var(--success)">Selected: ${escHtml(file.name)}</p>`;
}

function clearSelectedFile() {
  selectedFile = null;
  document.getElementById('fileInput').value = '';
  document.getElementById('selectedFileInfo').style.display = 'none';
  document.getElementById('uploadSubmitBtn').disabled = true;
  document.getElementById('dropZone').innerHTML = `
    <div class="drop-zone-icon">☁️</div>
    <p>Drag & drop file here or click to browse</p>
    <small>PDF, Word, Excel, Images — Up to 10MB</small>`;
}

// Drag & drop
const dz = document.getElementById('dropZone');
dz.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('drag-over'); });
dz.addEventListener('dragleave', () => dz.classList.remove('drag-over'));
dz.addEventListener('drop', e => {
  e.preventDefault(); dz.classList.remove('drag-over');
  const file = e.dataTransfer.files[0];
  if (file) { document.getElementById('fileInput').files = e.dataTransfer.files; handleFileSelected(document.getElementById('fileInput')); }
});

async function handleUploadSubmit() {
  const taskId = document.getElementById('uploadTaskId').value;
  if (!selectedFile || !taskId) return;

  const btn = document.getElementById('uploadSubmitBtn');
  btn.disabled = true;
  btn.innerHTML = '<div class="spinner"></div> Uploading...';

  const formData = new FormData();
  formData.append('file', selectedFile);

  try {
    const res = await fetch(`/api/tasks/${taskId}/attachments`, { method: 'POST', body: formData });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    closeModal('uploadModal');
    toast('File attached successfully!', 'success');
    await loadTasks();
  } catch (err) {
    toast(err.message, 'error');
    btn.disabled = false;
    btn.textContent = 'Upload to Cloud';
  }
}

// =============================================
//  EXCEL EXPORT
// =============================================
async function exportExcelReport() {
  let url = '/api/tasks/actions/export';
  if (currentProjectFilter) url += `?projectId=${currentProjectFilter}`;
  toast('Generating Excel report...', 'info');
  try {
    const res = await fetch(url);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    window.open(data.downloadUrl, '_blank');
    toast('Excel report exported successfully!', 'success');
  } catch (err) { toast(err.message, 'error'); }
}

// =============================================
//  HEALTH / OBSERVABILITY
// =============================================
async function fetchHealthQuiet() {
  try {
    const res = await fetch('/api/health');
    if (res.ok) {
      const d = await res.json();
      document.getElementById('cloudPillText').textContent = `${d.cloudEnvironment.provider} · Uptime ${formatUptime(d.uptimeSeconds)}`;
    }
  } catch {}
}

function formatUptime(s) {
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s/60)}m`;
  return `${Math.floor(s/3600)}h ${Math.floor((s%3600)/60)}m`;
}

async function openHealthModal() {
  openModal('healthModal');
  document.getElementById('healthContent').innerHTML = `
    <div style="text-align:center; padding:40px; color:var(--text-muted);">
      <div class="spinner" style="width:28px; height:28px; border-color:rgba(99,102,241,0.2); border-top-color:var(--primary); margin:0 auto 12px;"></div>
      <div>Loading Cloud Observability metrics...</div>
    </div>`;
  try {
    const res = await fetch('/api/health');
    const d   = await res.json();
    const statusDot = (s) => {
      if (s === 'Connected') return '<span class="status-dot"><span class="dot dot-green"></span> Connected</span>';
      if (s.includes('Fallback')) return '<span class="status-dot"><span class="dot dot-yellow"></span> Fallback Mode</span>';
      if (s.includes('Active')) return '<span class="status-dot"><span class="dot dot-green"></span> Active</span>';
      return '<span class="status-dot"><span class="dot dot-red"></span> ' + s + '</span>';
    };
    document.getElementById('healthContent').innerHTML = `
      <div class="metric-grid">
        <div class="metric-card">
          <div class="metric-label">Cloud Provider</div>
          <div class="metric-value" style="font-size:15px; font-weight:700;">${d.cloudEnvironment.provider}</div>
          <div class="metric-sub">${d.cloudEnvironment.platform}</div>
        </div>
        <div class="metric-card">
          <div class="metric-label">Runtime Environment</div>
          <div class="metric-value" style="font-size:15px;">Node ${d.cloudEnvironment.nodeVersion}</div>
          <div class="metric-sub">${d.cloudEnvironment.cpuCores} CPU Cores</div>
        </div>
        <div class="metric-card">
          <div class="metric-label">System Uptime</div>
          <div class="metric-value">${formatUptime(d.uptimeSeconds)}</div>
          <div class="metric-sub">${new Date(d.timestamp).toLocaleString('en-US')}</div>
        </div>
        <div class="metric-card">
          <div class="metric-label">Process Memory</div>
          <div class="metric-value">${d.processMetrics.heapUsedMB} MB</div>
          <div class="metric-sub">Heap / ${d.processMetrics.heapTotalMB} MB total</div>
        </div>
        <div class="metric-card">
          <div class="metric-label">Database (DBaaS)</div>
          <div class="metric-value" style="font-size:14px; margin:4px 0;">${statusDot(d.integrations.database)}</div>
          <div class="metric-sub">MongoDB Atlas</div>
        </div>
        <div class="metric-card">
          <div class="metric-label">Cache (Redis)</div>
          <div class="metric-value" style="font-size:14px; margin:4px 0;">${statusDot(d.integrations.caching)}</div>
          <div class="metric-sub">In-memory / Redis Cloud</div>
        </div>
        <div class="metric-card">
          <div class="metric-label">Message Queue</div>
          <div class="metric-value" style="font-size:14px; margin:4px 0;">${statusDot(d.integrations.backgroundQueue)}</div>
          <div class="metric-sub">BullMQ Worker</div>
        </div>
        <div class="metric-card">
          <div class="metric-label">AI Assistant (Chatbot)</div>
          <div class="metric-value" style="font-size:14px; margin:4px 0;">${statusDot(d.integrations.aiAssistant || 'Active')}</div>
          <div class="metric-sub">${d.integrations.aiAssistant || 'Smart RAG Assistant'}</div>
        </div>
        <div class="metric-card">
          <div class="metric-label">System RAM</div>
          <div class="metric-value">${d.cloudEnvironment.freeMemoryMB} MB</div>
          <div class="metric-sub">Free / ${d.cloudEnvironment.totalMemoryMB} MB total</div>
        </div>
      </div>`;
  } catch {
    document.getElementById('healthContent').innerHTML = '<p style="color:var(--danger); text-align:center; padding:30px;">Unable to connect to server</p>';
  }
}

// =============================================
//  UTILS
// =============================================
function escHtml(s) {
  if (!s) return '';
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function switchView(view, el) {
  document.querySelectorAll('.sidebar-item').forEach(i => i.classList.remove('active'));
  if (el) el.classList.add('active');

  document.querySelectorAll('.view-section').forEach(sec => sec.classList.remove('active'));
  const target = document.getElementById(`view-${view}`);
  if (target) target.classList.add('active');

  const titles = {
    myday: ['My Day', 'Your personal AI assistant & daily wellness hub'],
    kanban: ['All Tasks', 'Real-time task tracking & team management'],
    focus: ['Focus Timer', 'Deep work Pomodoro sessions synced to Cloud'],
    health: ['Health & Wellness', 'Track hydration, sleep, mood, BMI & mindfulness'],
    habits: ['Habits & Streaks', 'Build daily consistency and track your streaks'],
    calendar: ['Calendar', 'View task deadlines and daily wellness activity'],
    analytics: ['Analytics', 'Unified productivity & wellness insights']
  };
  if (titles[view]) {
    document.getElementById('pageTitle').textContent = titles[view][0];
    document.getElementById('pageSubtitle').textContent = titles[view][1];
  }

  if (view === 'myday') { renderMyDay(); loadWeeklyActivityBars(); }
  if (view === 'focus') { populatePomoTaskSelect(); loadFocusStats(); }
  if (view === 'health') { loadWellnessToday(); loadWellnessHistoryCharts(); }
  if (view === 'habits') { loadHabits(); }
  if (view === 'calendar') { loadCalendarWellnessAndRender(); }
  if (view === 'analytics') { loadUnifiedAnalyticsCharts(); }

  if (window.innerWidth <= 768) {
    document.getElementById('sidebar').classList.remove('open');
  }
}

// =============================================
//  LIVE CLOCK, GREETING & WEATHER (OPEN-METEO)
// =============================================
let todayWellness = {
  waterMl: 0, waterGoalMl: 2000, sleepHours: 0, sleepQuality: '',
  steps: 0, exerciseMinutes: 0, mood: '', energy: 0, heightCm: 0, weightKg: 0, note: ''
};
let focusStatsCache = { todayMinutes: 0, todayCount: 0, weekMinutes: 0, weekCount: 0, recentSessions: [] };
let charts = {};

function startLiveClock() {
  const update = () => {
    const now = new Date();
    const hour = now.getHours();
    const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    const name = currentUser && currentUser.name ? `, ${currentUser.name}` : '';
    const greetEl = document.getElementById('heroGreeting');
    if (greetEl) greetEl.textContent = `${greet}${name}! 👋`;
    const clockEl = document.getElementById('liveClock');
    if (clockEl) {
      clockEl.textContent = now.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) +
        ' · ' + now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    }
  };
  update();
  setInterval(update, 1000);
}

function getWeatherMeta(code) {
  if (code === 0) return ['☀️', 'Clear sky'];
  if ([1, 2].includes(code)) return ['⛅', 'Partly cloudy'];
  if (code === 3) return ['☁️', 'Overcast'];
  if ([45, 48].includes(code)) return ['🌫️', 'Foggy'];
  if ([51, 53, 55, 61, 63, 65].includes(code)) return ['🌧️', 'Rainy'];
  if ([80, 81, 82].includes(code)) return ['🌦️', 'Rain showers'];
  if ([95, 96, 99].includes(code)) return ['⛈️', 'Thunderstorm'];
  return ['🌤️', 'Pleasant'];
}

function changeWeatherCity() {
  fetchWeather();
}

async function fetchWeather() {
  const sel = document.getElementById('weatherCitySelect');
  const val = sel ? sel.value : '16.0544,108.2022,Da Nang';
  const [lat, lon] = val.split(',');
  try {
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current_weather=true`);
    if (!res.ok) throw new Error('Weather unavailable');
    const data = await res.json();
    const cw = data.current_weather;
    const [icon, desc] = getWeatherMeta(cw.weathercode);
    document.getElementById('weatherIcon').textContent = icon;
    document.getElementById('weatherTemp').textContent = `${Math.round(cw.temperature)}°C`;
    document.getElementById('weatherDesc').textContent = `${desc} · Wind ${Math.round(cw.windspeed)} km/h`;
  } catch {
    document.getElementById('weatherDesc').textContent = 'Weather unavailable';
  }
}

// =============================================
//  MY DAY OVERVIEW
// =============================================
function renderMyDay() {
  const total = allTasks.length;
  const done = allTasks.filter(t => t.status === 'DONE').length;
  const activeTasks = allTasks.filter(t => t.status !== 'DONE');
  const todayStr = new Date(Date.now() + 7 * 3600 * 1000).toISOString().split('T')[0];
  const overdue = activeTasks.filter(t => t.dueDate && t.dueDate < todayStr);
  const dueToday = activeTasks.filter(t => t.dueDate === todayStr);
  const urgent = activeTasks.filter(t => t.priority === 'Urgent');

  // Composite Score
  const taskRate = total > 0 ? done / total : 0;
  const waterGoal = todayWellness.waterGoalMl || 2000;
  const waterRate = Math.min((todayWellness.waterMl || 0) / waterGoal, 1);
  const sleepRate = Math.min((todayWellness.sleepHours || 0) / 8, 1);
  const focusRate = Math.min((focusStatsCache.todayMinutes || 0) / 100, 1);
  const score = Math.round(taskRate * 40 + focusRate * 25 + waterRate * 20 + sleepRate * 15);

  const scoreEl = document.getElementById('mydayScore');
  if (scoreEl) scoreEl.textContent = `${score}%`;
  const focusEl = document.getElementById('mydayFocus');
  if (focusEl) focusEl.textContent = `${focusStatsCache.todayMinutes || 0}m`;
  const waterEl = document.getElementById('mydayWater');
  if (waterEl) waterEl.textContent = `${todayWellness.waterMl || 0} ml`;
  const waterGoalSub = document.getElementById('mydayWaterGoalSub');
  if (waterGoalSub) waterGoalSub.textContent = `Goal: ${waterGoal} ml (${Math.round(waterRate * 100)}%)`;

  // Donezo Completed Tasks KPI + Semi-Circle Gauge
  const taskPct = total > 0 ? Math.round((done / total) * 100) : 0;
  const doneCntEl = document.getElementById('mydayDoneCount');
  if (doneCntEl) doneCntEl.textContent = done;
  const donePill = document.getElementById('mydayDonePctPill');
  if (donePill) donePill.textContent = `${taskPct}%`;
  const totalSub = document.getElementById('mydayTotalTasksSub');
  if (totalSub) totalSub.textContent = `of ${total} total tasks`;
  const gaugePct = document.getElementById('dzProgressPct');
  if (gaugePct) gaugePct.textContent = `${taskPct}%`;
  const gaugeArc = document.getElementById('dzGaugeArc');
  if (gaugeArc) gaugeArc.style.strokeDashoffset = (251.33 * (1 - taskPct / 100)).toFixed(2);

  // Morning Brief
  const briefEl = document.getElementById('heroBriefText');
  if (briefEl) {
    if (!currentUser) {
      briefEl.textContent = 'Sign in to unlock your personalized Morning Brief, live task priorities, focus timer, and daily wellness tracker.';
    } else {
      briefEl.textContent = `Today you have ${dueToday.length} task(s) due, ${overdue.length} overdue, and ${urgent.length} urgent. ` +
        `Hydration is at ${Math.round(waterRate * 100)}% and you've focused ${focusStatsCache.todayMinutes || 0} min so far. Let's make it a balanced, productive day!`;
    }
  }

  // Wellness snapshot
  const moodMap = { great: ['😄', 'Great'], good: ['🙂', 'Good'], okay: ['😐', 'Okay'], tired: ['😓', 'Tired'], stressed: ['😫', 'Stressed'] };
  document.getElementById('snapWaterText').textContent = `${todayWellness.waterMl || 0} / ${waterGoal} ml`;
  document.getElementById('snapSleepText').textContent = todayWellness.sleepHours > 0 ? `${todayWellness.sleepHours} hours (${todayWellness.sleepQuality || 'logged'})` : 'Not logged yet';
  const m = moodMap[todayWellness.mood];
  document.getElementById('snapMoodText').textContent = m ? m[1] : 'Not logged yet';
  document.getElementById('snapMoodEmoji').textContent = m ? m[0] : '🙂';
  document.getElementById('snapExerciseText').textContent = `${todayWellness.exerciseMinutes || 0} min · ${todayWellness.steps || 0} steps`;

  // Priority tasks list
  const listEl = document.getElementById('mydayTasksList');
  if (!listEl) return;
  if (!authToken) {
    listEl.innerHTML = `<div style="color:var(--text-muted); font-size:13px; padding:18px 0; text-align:center;">Sign in to see your tasks for today.</div>`;
    return;
  }

  const priorityOrder = { Urgent: 0, High: 1, Medium: 2, Low: 3 };
  const sorted = [...activeTasks].sort((a, b) => (priorityOrder[a.priority] ?? 2) - (priorityOrder[b.priority] ?? 2)).slice(0, 6);
  if (sorted.length === 0) {
    listEl.innerHTML = `<div style="color:var(--text-muted); font-size:13px; padding:18px 0; text-align:center;">🎉 All caught up! No pending tasks right now.</div>`;
    return;
  }
  listEl.innerHTML = sorted.map(t => `
    <div class="today-task-row">
      <input type="checkbox" class="today-check" onchange="quickCompleteTask('${t._id}')" title="Mark as completed" />
      <div style="flex:1; min-width:0;">
        <div style="font-size:13.5px; font-weight:600; color:var(--text); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escHtml(t.title)}</div>
        <div style="font-size:11.5px; color:var(--text-muted);">${t.dueDate ? `Due ${escHtml(t.dueDate)}` : 'No due date'} · ${escHtml(t.status)}</div>
      </div>
      <span class="prio-badge prio-${t.priority}">${t.priority}</span>
    </div>
  `).join('');
}

async function quickCompleteTask(taskId) {
  if (!authToken) return;
  try {
    const res = await fetch(`/api/tasks/${taskId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ status: 'DONE' })
    });
    if (!res.ok) throw new Error('Failed to update task');
    toast('Task completed! 🎉', 'success');
    await loadTasks();
    renderMyDay();
  } catch (err) {
    toast(err.message, 'error');
  }
}

// =============================================
//  HEALTH & WELLNESS HUB
// =============================================
let selectedMood = '';

function selectMood(mood) {
  selectedMood = mood;
  document.querySelectorAll('#moodPicker .mood-btn').forEach(btn => {
    btn.classList.toggle('selected', btn.dataset.mood === mood);
  });
}

async function loadWellnessToday() {
  if (!authToken) {
    todayWellness = { waterMl: 0, waterGoalMl: 2000, sleepHours: 0, sleepQuality: '', steps: 0, exerciseMinutes: 0, mood: '', energy: 0, heightCm: 0, weightKg: 0, note: '' };
    renderWellnessUI();
    return;
  }
  try {
    const res = await fetch('/api/wellness/today', { headers: { Authorization: `Bearer ${authToken}` } });
    if (res.ok) {
      const json = await res.json();
      todayWellness = json.data || todayWellness;
      const dateLabel = document.getElementById('wellnessDateLabel');
      if (dateLabel && json.date) dateLabel.textContent = json.date;
      renderWellnessUI();
      renderMyDay();
    }
  } catch {}
}

function renderWellnessUI() {
  const goal = todayWellness.waterGoalMl || 2000;
  const ml = todayWellness.waterMl || 0;
  const pct = Math.min(Math.round((ml / goal) * 100), 100);

  const mainVal = document.getElementById('waterMainValue');
  if (mainVal) mainVal.textContent = `${ml} / ${goal} ml`;
  const barFill = document.getElementById('waterBarFill');
  if (barFill) barFill.style.width = `${pct}%`;
  const healthRing = document.getElementById('healthWaterRing');
  if (healthRing) healthRing.style.strokeDashoffset = (213.63 * (1 - pct / 100)).toFixed(2);
  const badge = document.getElementById('waterPctBadge');
  if (badge) badge.textContent = `${pct}%`;
  const goalInput = document.getElementById('waterGoalInput');
  if (goalInput) goalInput.value = goal;

  const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ''; };
  setVal('wSleepHours', todayWellness.sleepHours);
  setVal('wExerciseMin', todayWellness.exerciseMinutes);
  setVal('wSteps', todayWellness.steps);
  setVal('wSleepQuality', todayWellness.sleepQuality);
  setVal('wEnergy', todayWellness.energy || '0');
  setVal('wNote', todayWellness.note);
  setVal('bmiHeight', todayWellness.heightCm);
  setVal('bmiWeight', todayWellness.weightKg);

  selectMood(todayWellness.mood || '');
  calculateBMI();
}

async function quickAddWater(amountMl) {
  if (!authToken) { toast('Please sign in to track water intake', 'error'); openAuthModal(); return; }
  try {
    const res = await fetch('/api/wellness/water', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ amountMl })
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error);
    todayWellness = json.data;
    renderWellnessUI();
    renderMyDay();
    toast(`Logged +${amountMl} ml water! 💧`, 'success');
    if (document.getElementById('view-health').classList.contains('active')) {
      loadWellnessHistoryCharts();
    }
  } catch (err) { toast(err.message, 'error'); }
}

async function resetWaterToday() {
  if (!authToken) return;
  try {
    const res = await fetch('/api/wellness/water', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ reset: true })
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error);
    todayWellness = json.data;
    renderWellnessUI();
    renderMyDay();
    toast('Water intake reset for today', 'info');
    loadWellnessHistoryCharts();
  } catch (err) { toast(err.message, 'error'); }
}

async function saveWaterGoal() {
  if (!authToken) { toast('Please sign in first', 'error'); return; }
  const waterGoalMl = Number(document.getElementById('waterGoalInput').value) || 2000;
  try {
    const res = await fetch('/api/wellness/water', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ waterGoalMl })
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error);
    todayWellness = json.data;
    renderWellnessUI();
    renderMyDay();
    toast('Daily hydration goal updated!', 'success');
  } catch (err) { toast(err.message, 'error'); }
}

async function saveWellnessForm(e) {
  e.preventDefault();
  if (!authToken) { toast('Please sign in to save your health check-in', 'error'); openAuthModal(); return; }
  const payload = {
    sleepHours: Number(document.getElementById('wSleepHours').value) || 0,
    exerciseMinutes: Number(document.getElementById('wExerciseMin').value) || 0,
    steps: Number(document.getElementById('wSteps').value) || 0,
    sleepQuality: document.getElementById('wSleepQuality').value || '',
    energy: Number(document.getElementById('wEnergy').value) || 0,
    mood: selectedMood || '',
    note: document.getElementById('wNote').value.trim()
  };
  try {
    const res = await fetch('/api/wellness/log', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify(payload)
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error);
    todayWellness = json.data;
    renderWellnessUI();
    renderMyDay();
    toast('Daily health check-in saved! 💚', 'success');
    loadWellnessHistoryCharts();
  } catch (err) { toast(err.message, 'error'); }
}

function calculateBMI() {
  const h = Number(document.getElementById('bmiHeight')?.value) || 0;
  const w = Number(document.getElementById('bmiWeight')?.value) || 0;
  const valEl = document.getElementById('bmiValue');
  const catEl = document.getElementById('bmiCategory');
  const advEl = document.getElementById('bmiAdvice');
  if (!valEl || !catEl || !advEl) return;

  if (h <= 0 || w <= 0) {
    valEl.textContent = '--';
    catEl.textContent = 'Enter height & weight';
    catEl.style.background = 'var(--surface)';
    catEl.style.color = 'var(--text-muted)';
    advEl.textContent = 'Healthy range: 18.5 – 24.9';
    return;
  }
  const hm = h / 100;
  const bmi = +(w / (hm * hm)).toFixed(1);
  valEl.textContent = bmi;
  if (bmi < 18.5) {
    catEl.textContent = 'Underweight'; catEl.style.background = '#fef3c7'; catEl.style.color = '#92400e';
    advEl.textContent = 'Consider balanced nutrition with higher healthy calories.';
  } else if (bmi < 25) {
    catEl.textContent = 'Healthy Weight'; catEl.style.background = '#dcfce7'; catEl.style.color = '#166534';
    advEl.textContent = 'Great job! Maintain regular movement and hydration.';
  } else if (bmi < 30) {
    catEl.textContent = 'Overweight'; catEl.style.background = '#ffedd5'; catEl.style.color = '#9a3412';
    advEl.textContent = 'Light daily cardio and mindful hydration can help.';
  } else {
    catEl.textContent = 'Obese'; catEl.style.background = '#fee2e2'; catEl.style.color = '#991b1b';
    advEl.textContent = 'Consider consulting a healthcare professional for guidance.';
  }
}

async function saveBmiMeasurements() {
  if (!authToken) { toast('Please sign in first', 'error'); return; }
  const heightCm = Number(document.getElementById('bmiHeight').value) || 0;
  const weightKg = Number(document.getElementById('bmiWeight').value) || 0;
  try {
    const res = await fetch('/api/wellness/log', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ heightCm, weightKg })
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error);
    todayWellness = json.data;
    toast('Measurements saved to your profile!', 'success');
  } catch (err) { toast(err.message, 'error'); }
}

// Guided 4-7-8 Breathing Exercise
let breathTimer = null;
let breathRunning = false;

function toggleBreathing() {
  if (breathRunning) { stopBreathing(); return; }
  breathRunning = true;
  document.getElementById('breathStartBtn').textContent = '⏸ Running...';
  runBreathCycle();
}

function runBreathCycle() {
  if (!breathRunning) return;
  const circle = document.getElementById('breathCircle');
  const label = document.getElementById('breathLabel');
  const count = document.getElementById('breathCount');

  const phases = [
    { cls: 'inhale', text: 'Inhale', secs: 4 },
    { cls: 'hold', text: 'Hold', secs: 7 },
    { cls: 'exhale', text: 'Exhale', secs: 8 }
  ];

  let pIdx = 0;
  const stepPhase = () => {
    if (!breathRunning) return;
    const p = phases[pIdx];
    circle.className = `breath-circle ${p.cls}`;
    label.textContent = p.text;
    let remaining = p.secs;
    count.textContent = `${remaining}s`;

    clearInterval(breathTimer);
    breathTimer = setInterval(() => {
      if (!breathRunning) { clearInterval(breathTimer); return; }
      remaining--;
      if (remaining > 0) {
        count.textContent = `${remaining}s`;
      } else {
        clearInterval(breathTimer);
        pIdx = (pIdx + 1) % phases.length;
        stepPhase();
      }
    }, 1000);
  };
  stepPhase();
}

function stopBreathing() {
  breathRunning = false;
  clearInterval(breathTimer);
  const circle = document.getElementById('breathCircle');
  if (circle) circle.className = 'breath-circle';
  const label = document.getElementById('breathLabel');
  if (label) label.textContent = 'Ready';
  const count = document.getElementById('breathCount');
  if (count) count.textContent = '';
  const btn = document.getElementById('breathStartBtn');
  if (btn) btn.textContent = '▶ Start Session';
}

// =============================================
//  POMODORO FOCUS TIMER
// =============================================
let pomoMode = 'focus';
let pomoDurationMin = 25;
let pomoSecondsLeft = 25 * 60;
let pomoInterval = null;
let pomoRunning = false;
let eyeCareInterval = null;

function playChime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.8);
    osc.connect(gain); gain.connect(ctx.destination);
    osc.start(); osc.stop(ctx.currentTime + 0.8);
  } catch {}
}

function setPomoMode(mode, minutes) {
  pausePomoTimer();
  pomoMode = mode;
  pomoDurationMin = minutes;
  pomoSecondsLeft = minutes * 60;
  document.querySelectorAll('[id^="pomoBtn-"]').forEach(b => b.classList.remove('active'));
  const btn = document.getElementById(`pomoBtn-${mode}`);
  if (btn) btn.classList.add('active');
  document.getElementById('pomoPhaseLabel').textContent =
    mode === 'focus' ? 'Ready to focus' : mode === 'short_break' ? 'Short break' : 'Long break';
  updatePomoDisplay();
}

function updatePomoDisplay() {
  const m = String(Math.floor(pomoSecondsLeft / 60)).padStart(2, '0');
  const s = String(pomoSecondsLeft % 60).padStart(2, '0');
  const disp = document.getElementById('pomoDisplay');
  if (disp) disp.textContent = `${m}:${s}`;
  const dzClock = document.getElementById('dzTrackerClock');
  if (dzClock) dzClock.textContent = `${m}:${s}`;
  const miniText = document.getElementById('miniPomoText');
  if (miniText) miniText.textContent = `${m}:${s}`;
  const total = pomoDurationMin * 60;
  const pct = total > 0 ? ((total - pomoSecondsLeft) / total) * 100 : 0;
  const ring = document.getElementById('pomoRing');
  if (ring) ring.style.setProperty('--pomo-pct', `${pct}%`);
}

function togglePomoTimer() {
  if (pomoRunning) { pausePomoTimer(); return; }
  pomoRunning = true;
  document.getElementById('pomoStartBtn').textContent = '⏸ Pause';
  const dzPlay = document.getElementById('dzTrackerPlayBtn');
  if (dzPlay) dzPlay.textContent = '⏸';
  document.getElementById('miniPomoPill').classList.add('show');
  document.getElementById('pomoPhaseLabel').textContent =
    pomoMode === 'focus' ? 'Deep Focus...' : 'Take a breath & relax';

  pomoInterval = setInterval(async () => {
    if (pomoSecondsLeft > 0) {
      pomoSecondsLeft--;
      updatePomoDisplay();
    } else {
      pausePomoTimer();
      playChime();
      await logPomoSession();
      toast(pomoMode === 'focus' ? 'Focus session completed! Time for a break ☕' : 'Break finished! Ready for next focus session 🎯', 'success');
      pomoSecondsLeft = pomoDurationMin * 60;
      updatePomoDisplay();
    }
  }, 1000);
}

function pausePomoTimer() {
  pomoRunning = false;
  clearInterval(pomoInterval);
  const btn = document.getElementById('pomoStartBtn');
  if (btn) btn.textContent = '▶ Start';
  const dzPlay = document.getElementById('dzTrackerPlayBtn');
  if (dzPlay) dzPlay.textContent = '▶';
}

function resetPomoTimer() {
  pausePomoTimer();
  pomoSecondsLeft = pomoDurationMin * 60;
  updatePomoDisplay();
  document.getElementById('miniPomoPill').classList.remove('show');
  document.getElementById('pomoPhaseLabel').textContent = 'Ready to focus';
}

async function completePomoSessionNow() {
  await logPomoSession();
  resetPomoTimer();
}

async function logPomoSession() {
  if (!authToken) { toast('Sign in to save focus sessions to Cloud', 'info'); return; }
  const sel = document.getElementById('pomoTaskSelect');
  const taskId = sel && sel.value ? sel.value : null;
  const taskTitle = sel && sel.value ? sel.options[sel.selectedIndex].text : '';
  try {
    const res = await fetch('/api/focus/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ taskId, taskTitle, durationMinutes: pomoDurationMin, mode: pomoMode })
    });
    if (res.ok) {
      toast(`Saved ${pomoDurationMin}m ${pomoMode.replace('_', ' ')} session!`, 'success');
      await loadFocusStats();
      renderMyDay();
    }
  } catch {}
}

function populatePomoTaskSelect() {
  const sel = document.getElementById('pomoTaskSelect');
  if (!sel) return;
  const current = sel.value;
  sel.innerHTML = '<option value="">(General focus session)</option>';
  allTasks.filter(t => t.status !== 'DONE').forEach(t => {
    sel.innerHTML += `<option value="${t._id}">${escHtml(t.title)}</option>`;
  });
  if (current) sel.value = current;
}

async function loadFocusStats() {
  if (!authToken) return;
  try {
    const res = await fetch('/api/focus/stats', { headers: { Authorization: `Bearer ${authToken}` } });
    if (!res.ok) return;
    const data = await res.json();
    focusStatsCache = data;
    const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    setTxt('focusTodayMin', `${data.todayMinutes || 0} min`);
    setTxt('focusTodayCnt', `${data.todayCount || 0} session(s)`);
    setTxt('focusWeekMin', `${data.weekMinutes || 0} min`);
    setTxt('focusWeekCnt', `${data.weekCount || 0} session(s)`);

    const list = document.getElementById('focusRecentList');
    if (list) {
      if (!data.recentSessions || data.recentSessions.length === 0) {
        list.innerHTML = `<div style="color:var(--text-muted); font-size:13px; text-align:center; padding:20px 0;">No focus sessions recorded yet.</div>`;
      } else {
        list.innerHTML = data.recentSessions.map(s => `
          <div class="wellness-mini-stat" style="margin-bottom:8px;">
            <div style="min-width:0;">
              <div style="font-size:13px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escHtml(s.taskTitle || 'General Focus')}</div>
              <div style="font-size:11px; color:var(--text-muted);">${escHtml(s.date)} · ${escHtml(s.mode.replace('_', ' '))}</div>
            </div>
            <span class="bmi-badge" style="background:var(--primary-bg); color:var(--primary);">${s.durationMinutes} min</span>
          </div>
        `).join('');
      }
    }
    renderMyDay();
  } catch {}
}

function toggleEyeCareReminder() {
  const on = document.getElementById('eyeCareToggle')?.checked;
  clearInterval(eyeCareInterval);
  if (on) {
    toast('👁️ 20-20-20 Eye-care reminder enabled (every 20 min)', 'info');
    eyeCareInterval = setInterval(() => {
      playChime();
      toast('👁️ Eye break! Look 20 feet away for 20 seconds and blink.', 'info');
    }, 20 * 60 * 1000);
  }
}

// =============================================
//  CHART.JS ANALYTICS & WELLNESS TRENDS
// =============================================
function destroyChart(key) {
  if (charts[key]) { charts[key].destroy(); delete charts[key]; }
}

async function loadWellnessHistoryCharts() {
  if (!authToken || typeof Chart === 'undefined') return;
  try {
    const res = await fetch('/api/wellness/history?days=7', { headers: { Authorization: `Bearer ${authToken}` } });
    if (!res.ok) return;
    const json = await res.json();
    const rows = json.data || [];
    const labels = rows.map(r => r.label);

    destroyChart('water');
    const wCtx = document.getElementById('waterChart');
    if (wCtx) {
      charts.water = new Chart(wCtx, {
        type: 'bar',
        data: {
          labels,
          datasets: [{
            label: 'Water (ml)',
            data: rows.map(r => r.waterMl),
            backgroundColor: 'rgba(14, 165, 233, 0.75)',
            borderRadius: 6
          }]
        },
        options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true } } }
      });
    }

    destroyChart('sleep');
    const sCtx = document.getElementById('sleepChart');
    if (sCtx) {
      charts.sleep = new Chart(sCtx, {
        type: 'line',
        data: {
          labels,
          datasets: [{
            label: 'Sleep (hours)',
            data: rows.map(r => r.sleepHours),
            borderColor: '#8b5cf6',
            backgroundColor: 'rgba(139, 92, 246, 0.15)',
            fill: true,
            tension: 0.35
          }]
        },
        options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, suggestedMax: 10 } } }
      });
    }
  } catch {}
}

async function loadUnifiedAnalyticsCharts() {
  if (!authToken || typeof Chart === 'undefined') return;
  try {
    const res = await fetch('/api/wellness/analytics', { headers: { Authorization: `Bearer ${authToken}` } });
    if (!res.ok) return;
    const data = await res.json();

    document.getElementById('anOverallScore').textContent = `${data.totals.overallScore}%`;
    document.getElementById('anWeekFocus').textContent = `${data.totals.weekFocusMinutes} min`;
    document.getElementById('anOverdueToday').textContent = `${data.totals.overdue} / ${data.totals.dueToday}`;

    destroyChart('status');
    const stCtx = document.getElementById('statusChart');
    if (stCtx) {
      charts.status = new Chart(stCtx, {
        type: 'doughnut',
        data: {
          labels: ['To Do', 'In Progress', 'In Review', 'Completed'],
          datasets: [{
            data: [
              data.statusCounts.TODO || 0,
              data.statusCounts.IN_PROGRESS || 0,
              data.statusCounts.IN_REVIEW || 0,
              data.statusCounts.DONE || 0
            ],
            backgroundColor: ['#94a3b8', '#6366f1', '#f59e0b', '#10b981']
          }]
        },
        options: { responsive: true, maintainAspectRatio: false }
      });
    }

    destroyChart('priority');
    const prCtx = document.getElementById('priorityChart');
    if (prCtx) {
      charts.priority = new Chart(prCtx, {
        type: 'bar',
        data: {
          labels: ['Low', 'Medium', 'High', 'Urgent'],
          datasets: [{
            label: 'Tasks',
            data: [
              data.priorityCounts.Low || 0,
              data.priorityCounts.Medium || 0,
              data.priorityCounts.High || 0,
              data.priorityCounts.Urgent || 0
            ],
            backgroundColor: ['#3b82f6', '#eab308', '#f97316', '#ef4444'],
            borderRadius: 6
          }]
        },
        options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } }
      });
    }

    destroyChart('focus');
    const fCtx = document.getElementById('focusChart');
    if (fCtx) {
      charts.focus = new Chart(fCtx, {
        type: 'bar',
        data: {
          labels: data.daily.map(d => d.label),
          datasets: [{
            label: 'Focus Minutes',
            data: data.daily.map(d => d.focusMinutes),
            backgroundColor: 'rgba(99, 102, 241, 0.8)',
            borderRadius: 6
          }]
        },
        options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true } } }
      });
    }
  } catch {}
}

// =============================================
//  VOICE INPUT FOR AI CHATBOT (WEB SPEECH API)
// =============================================
let speechRec = null;
function startVoiceInput() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const micBtn = document.getElementById('chatMicBtn');
  if (!SpeechRecognition) {
    toast('Voice input is not supported in this browser (try Chrome/Edge).', 'error');
    return;
  }
  if (speechRec) {
    speechRec.stop();
    speechRec = null;
    if (micBtn) micBtn.classList.remove('recording');
    return;
  }
  speechRec = new SpeechRecognition();
  speechRec.lang = 'en-US';
  speechRec.interimResults = false;
  if (micBtn) micBtn.classList.add('recording');
  toast('🎙️ Listening... Speak your command now', 'info');

  speechRec.onresult = (event) => {
    const transcript = event.results[0][0].transcript;
    const input = document.getElementById('chatInput');
    if (input) {
      input.value = transcript;
      sendChatMessage(transcript);
    }
  };
  speechRec.onerror = () => {
    toast('Could not capture voice. Please try again.', 'error');
  };
  speechRec.onend = () => {
    speechRec = null;
    if (micBtn) micBtn.classList.remove('recording');
  };
  speechRec.start();
}

// =============================================
//  FEATURE 1: HABIT TRACKER & STREAKS
// =============================================
let habitsCache = [];

async function loadHabits() {
  const container = document.getElementById('habitsListContainer');
  if (!container) return;
  if (!authToken) {
    document.getElementById('habitBestStreak').textContent = '0';
    document.getElementById('habitDoneToday').textContent = '0';
    document.getElementById('habitRatePill').textContent = '0%';
    document.getElementById('habitTotalSub').textContent = 'of 0 habits';
    container.innerHTML = `<div style="text-align:center; padding:28px; color:var(--text-muted); font-size:13.5px;">Sign in to track your daily habits and streaks.</div>`;
    return;
  }
  try {
    const res = await fetch('/api/habits', { headers: { Authorization: `Bearer ${authToken}` } });
    if (!res.ok) throw new Error('Failed to load habits');
    const json = await res.json();
    habitsCache = json.data || [];
    const s = json.summary || { total: 0, completedToday: 0, completionRate: 0, bestStreak: 0 };
    document.getElementById('habitBestStreak').textContent = s.bestStreak;
    document.getElementById('habitDoneToday').textContent = s.completedToday;
    document.getElementById('habitRatePill').textContent = `${s.completionRate}%`;
    document.getElementById('habitTotalSub').textContent = `of ${s.total} habits`;
    renderHabitsList();
  } catch (err) {
    toast(err.message, 'error');
  }
}

function renderHabitsList() {
  const container = document.getElementById('habitsListContainer');
  if (!container) return;
  if (habitsCache.length === 0) {
    container.innerHTML = `<div style="text-align:center; padding:28px; color:var(--text-muted); font-size:13.5px;">🌱 No habits yet. Create your first daily habit above!</div>`;
    return;
  }
  const dayLetters = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  container.innerHTML = habitsCache.map(h => `
    <div class="habit-row">
      <div style="display:flex; align-items:center; gap:12px; flex:1; min-width:190px;">
        <button class="habit-check-btn ${h.completedToday ? 'done' : ''}" onclick="toggleHabitDate('${h._id}')" title="Toggle today">
          ${h.completedToday ? '✓' : ''}
        </button>
        <div>
          <div style="font-size:14.5px; font-weight:700; color:var(--text);">${escHtml(h.icon)} ${escHtml(h.title)}</div>
          <div style="font-size:11.5px; color:var(--text-muted);">${escHtml(h.category)} · ${h.weekProgress}/7 this week</div>
        </div>
      </div>
      <div class="habit-grid">
        ${(h.weekGrid || []).map(g => {
          const dl = dayLetters[new Date(g.date + 'T00:00:00').getDay()];
          return `<button class="habit-day-sq ${g.done ? 'done' : ''}" onclick="toggleHabitDate('${h._id}', '${g.date}')" title="${g.date}">${dl}</button>`;
        }).join('')}
      </div>
      <div style="display:flex; align-items:center; gap:8px;">
        <span class="dz-status-pill ${h.streak > 0 ? 'dz-pill-green' : 'dz-pill-amber'}">🔥 ${h.streak}d</span>
        <button class="task-action-btn del" onclick="deleteHabit('${h._id}')" title="Delete habit">🗑️</button>
      </div>
    </div>
  `).join('');
}

async function handleCreateHabit(e) {
  e.preventDefault();
  if (!authToken) { toast('Please sign in first', 'error'); openAuthModal(); return; }
  const title = document.getElementById('habitTitleInput').value.trim();
  const icon = document.getElementById('habitIcon').value;
  const category = document.getElementById('habitCategory').value;
  if (!title) return;
  try {
    const res = await fetch('/api/habits', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ title, icon, category })
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error);
    document.getElementById('habitTitleInput').value = '';
    toast(json.message || 'Habit created!', 'success');
    await loadHabits();
  } catch (err) { toast(err.message, 'error'); }
}

async function toggleHabitDate(habitId, date) {
  if (!authToken) return;
  try {
    const body = date ? { date } : {};
    const res = await fetch(`/api/habits/${habitId}/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify(body)
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error);
    toast(json.message, 'success');
    await loadHabits();
  } catch (err) { toast(err.message, 'error'); }
}

async function deleteHabit(habitId) {
  if (!authToken) return;
  try {
    const res = await fetch(`/api/habits/${habitId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authToken}` }
    });
    if (!res.ok) throw new Error('Failed to delete habit');
    toast('Habit removed', 'info');
    await loadHabits();
  } catch (err) { toast(err.message, 'error'); }
}

// =============================================
//  FEATURE 2: CALENDAR VIEW
// =============================================
let calYear = new Date().getFullYear();
let calMonth = new Date().getMonth(); // 0-indexed
let calSelectedDate = new Date(Date.now() + 7 * 3600 * 1000).toISOString().split('T')[0];
let calWellnessMap = new Map();

async function loadCalendarWellnessAndRender() {
  if (authToken) {
    try {
      const res = await fetch('/api/wellness/history?days=30', { headers: { Authorization: `Bearer ${authToken}` } });
      if (res.ok) {
        const json = await res.json();
        calWellnessMap = new Map((json.data || []).map(w => [w.date, w]));
      }
    } catch {}
  }
  renderCalendar();
  renderSelectedCalendarDay();
}

function shiftCalendarMonth(delta) {
  calMonth += delta;
  if (calMonth < 0) { calMonth = 11; calYear--; }
  if (calMonth > 11) { calMonth = 0; calYear++; }
  renderCalendar();
}

function goCalendarToday() {
  const now = new Date();
  calYear = now.getFullYear();
  calMonth = now.getMonth();
  calSelectedDate = new Date(Date.now() + 7 * 3600 * 1000).toISOString().split('T')[0];
  renderCalendar();
  renderSelectedCalendarDay();
}

function selectCalendarDate(dateStr) {
  calSelectedDate = dateStr;
  renderCalendar();
  renderSelectedCalendarDay();
}

function renderCalendar() {
  const grid = document.getElementById('calDaysGrid');
  const titleEl = document.getElementById('calMonthTitle');
  if (!grid || !titleEl) return;

  const monthNames = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  titleEl.textContent = `${monthNames[calMonth]} ${calYear}`;

  const firstDay = new Date(calYear, calMonth, 1).getDay();
  const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
  const prevMonthDays = new Date(calYear, calMonth, 0).getDate();
  const todayStr = new Date(Date.now() + 7 * 3600 * 1000).toISOString().split('T')[0];

  const pad = (n) => String(n).padStart(2, '0');
  const fmt = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;

  const tasksByDate = new Map();
  allTasks.forEach(t => {
    if (t.dueDate) {
      if (!tasksByDate.has(t.dueDate)) tasksByDate.set(t.dueDate, []);
      tasksByDate.get(t.dueDate).push(t);
    }
  });

  let cells = '';
  const totalCells = Math.ceil((firstDay + daysInMonth) / 7) * 7;

  for (let i = 0; i < totalCells; i++) {
    let y = calYear, m = calMonth, d, isOther = false;
    if (i < firstDay) {
      d = prevMonthDays - firstDay + i + 1;
      m = calMonth - 1; if (m < 0) { m = 11; y--; }
      isOther = true;
    } else if (i >= firstDay + daysInMonth) {
      d = i - (firstDay + daysInMonth) + 1;
      m = calMonth + 1; if (m > 11) { m = 0; y++; }
      isOther = true;
    } else {
      d = i - firstDay + 1;
    }

    const ds = fmt(y, m, d);
    const dayTasks = tasksByDate.get(ds) || [];
    const w = calWellnessMap.get(ds);
    const hasWellness = w && ((w.waterMl || 0) > 0 || (w.sleepHours || 0) > 0 || (w.exerciseMinutes || 0) > 0);
    const cls = ['cal-cell', isOther ? 'other-month' : '', ds === todayStr ? 'today' : '', ds === calSelectedDate ? 'selected' : ''].filter(Boolean).join(' ');

    cells += `
      <div class="${cls}" onclick="selectCalendarDate('${ds}')">
        <div class="cal-day-num">
          <span>${d}</span>
          ${hasWellness ? '<span class="cal-wellness-dot" title="Wellness logged"></span>' : ''}
        </div>
        ${dayTasks.slice(0, 2).map(t => `<div class="cal-task-dot ${t.priority === 'Urgent' ? 'urgent' : t.priority === 'High' ? 'high' : ''}">${escHtml(t.title)}</div>`).join('')}
        ${dayTasks.length > 2 ? `<div style="font-size:9.5px; color:var(--text-muted); font-weight:700;">+${dayTasks.length - 2} more</div>` : ''}
      </div>
    `;
  }
  grid.innerHTML = cells;
}

function renderSelectedCalendarDay() {
  const titleEl = document.getElementById('calSelectedTitle');
  const box = document.getElementById('calSelectedContent');
  if (!titleEl || !box) return;
  titleEl.textContent = calSelectedDate;

  const dayTasks = allTasks.filter(t => t.dueDate === calSelectedDate);
  const w = calWellnessMap.get(calSelectedDate);

  let html = '';
  if (w && ((w.waterMl || 0) > 0 || (w.sleepHours || 0) > 0 || (w.exerciseMinutes || 0) > 0)) {
    html += `
      <div style="background:var(--primary-bg); border:1px solid #bbf7d0; border-radius:12px; padding:12px; margin-bottom:12px; font-size:12.5px; color:#14532d;">
        <div style="font-weight:700; margin-bottom:4px;">💚 Wellness Log</div>
        💧 ${w.waterMl || 0} ml · 😴 ${w.sleepHours || 0}h · 🏃 ${w.exerciseMinutes || 0} min
      </div>`;
  }

  if (dayTasks.length === 0) {
    html += `<div style="color:var(--text-muted); font-size:13px; text-align:center; padding:18px 0;">No tasks due on this day.</div>`;
  } else {
    html += dayTasks.map(t => `
      <div class="today-task-row" style="cursor:pointer;" onclick="openEditTaskModal(event, '${t._id}')">
        <div style="flex:1; min-width:0;">
          <div style="font-size:13px; font-weight:700; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escHtml(t.title)}</div>
          <div style="font-size:11px; color:var(--text-muted);">${escHtml(t.status)}</div>
        </div>
        <span class="prio-badge prio-${t.priority}">${t.priority}</span>
      </div>
    `).join('');
  }
  box.innerHTML = html;
}

async function openTaskOnSelectedDate() {
  await openTaskModal();
  const dueInput = document.getElementById('taskDueDate');
  if (dueInput && calSelectedDate) dueInput.value = calSelectedDate;
}

// =============================================
//  FEATURE 3: DAILY EMAIL DIGEST (DEMO TRIGGER)
// =============================================
async function sendDailyDigestNow() {
  if (!authToken) { toast('Please sign in first to send a Daily Digest', 'error'); openAuthModal(); return; }
  toast('📧 Generating & sending your Daily Digest email...', 'info');
  try {
    const res = await fetch('/api/digest/send', {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` }
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to send digest');
    toast(`✅ Daily Digest sent via ${data.deliveryMode}!`, 'success');
    const s = data.summary || {};
    const msg = `Digest sent!\n\n• Overdue: ${s.overdueCount || 0}\n• Due Today: ${s.dueTodayCount || 0}\n• Urgent: ${s.urgentCount || 0}\n• Hydration: ${s.waterMl || 0} / ${s.waterGoal || 2000} ml\n• Habits Done: ${s.habitsDone || 0} / ${s.habitsTotal || 0}\n\nDelivery: ${data.deliveryMode}` +
      (data.previewUrl ? '\n\nClick "Open Preview" to inspect the email in Ethereal Cloud Simulation!' : '');
    showConfirm('📧 Daily Digest Sent', msg, () => {
      if (data.previewUrl) window.open(data.previewUrl, '_blank');
    });
    const okBtn = document.getElementById('confirmOkBtn');
    if (okBtn) okBtn.textContent = data.previewUrl ? 'Open Preview' : 'Done';
  } catch (err) {
    toast(err.message, 'error');
  }
}

// =============================================
//  FEATURE 4: LIVE WEEKLY ACTIVITY PILL BARS
// =============================================
async function loadWeeklyActivityBars() {
  const wrap = document.getElementById('dzWeeklyBars');
  if (!wrap || !authToken) return;
  try {
    const res = await fetch('/api/wellness/analytics', { headers: { Authorization: `Bearer ${authToken}` } });
    if (!res.ok) return;
    const data = await res.json();
    const daily = data.daily || [];
    if (daily.length === 0) return;

    const scores = daily.map(d => (d.focusMinutes || 0) + Math.round((d.waterMl || 0) / 50) + (d.exerciseMinutes || 0));
    const maxVal = Math.max(...scores, 40);
    const dayLetters = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

    wrap.innerHTML = daily.map((d, idx) => {
      const val = scores[idx];
      const pct = val > 0 ? Math.max(Math.round((val / maxVal) * 96), 24) : 34;
      const dl = dayLetters[new Date(d.date + 'T00:00:00').getDay()];
      let cls = 'striped';
      if (idx === daily.length - 1 && val > 0) cls = 'solid-deep';
      else if (val >= maxVal * 0.65 && val > 0) cls = 'solid-mid';
      else if (val > 0) cls = 'solid-light';
      const tip = `${d.date}: ${d.focusMinutes || 0}m focus · ${d.waterMl || 0}ml water · ${d.sleepHours || 0}h sleep`;
      return `<div class="dz-bar-col" title="${tip}"><div class="dz-bar-pill ${cls}" style="height:${pct}%;"></div><span class="dz-bar-day">${dl}</span></div>`;
    }).join('');
  } catch {}
}

// =============================================
//  SMART CHATBOT ASSISTANT (UPGRADED AGENTIC AI)
// =============================================
let isChatOpen = false;
let chatMessagesHistory = [];
let chatAutoSpeak = false;

const CHAT_SLASH_COMMANDS = [
  { cmd: '/plan', desc: 'AI Daily Planner (Morning / Afternoon / Wellness)', autoSend: true },
  { cmd: '/task ', desc: 'Create task (e.g. /task Cloud report tomorrow urgent)', autoSend: false },
  { cmd: '/done ', desc: 'Mark a task complete by name', autoSend: false },
  { cmd: '/water 250', desc: 'Log +250ml water intake', autoSend: true },
  { cmd: '/sleep 7.5', desc: 'Log sleep hours (e.g. /sleep 7.5)', autoSend: false },
  { cmd: '/exercise 30', desc: 'Log exercise minutes', autoSend: true },
  { cmd: '/mood great', desc: 'Update mood (great/good/okay/tired/stressed)', autoSend: false },
  { cmd: '/habit ', desc: 'Check in a daily habit by name', autoSend: false },
  { cmd: '/focus 25', desc: 'Launch 25m Pomodoro Focus Timer', autoSend: true },
  { cmd: '/digest', desc: 'Send Daily Email Digest now', autoSend: true }
];

function toggleChatAutoSpeak() {
  chatAutoSpeak = !chatAutoSpeak;
  const btn = document.getElementById('chatTtsToggleBtn');
  if (btn) {
    btn.textContent = chatAutoSpeak ? '🔊' : '🔇';
    btn.classList.toggle('tts-active', chatAutoSpeak);
  }
  if (!chatAutoSpeak && window.speechSynthesis) {
    window.speechSynthesis.cancel();
  }
  toast(chatAutoSpeak ? '🔊 Voice replies enabled' : '🔇 Voice replies muted', 'info');
}

function speakChatText(rawText) {
  if (!window.speechSynthesis || !rawText) return;
  window.speechSynthesis.cancel();
  const clean = String(rawText)
    .replace(/\*\*/g, '')
    .replace(/\*/g, '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return;
  const utter = new SpeechSynthesisUtterance(clean.slice(0, 450));
  const isVi = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(clean);
  utter.lang = isVi ? 'vi-VN' : 'en-US';
  utter.rate = 1.05;
  window.speechSynthesis.speak(utter);
}

function clearChatHistory() {
  if (window.speechSynthesis) window.speechSynthesis.cancel();
  renderInitialBotMessage();
  toast('Chat history cleared', 'info');
}

function handleChatInputSlash(val) {
  const menu = document.getElementById('chatSlashMenu');
  if (!menu) return;
  if (!val || !val.startsWith('/')) {
    menu.classList.remove('show');
    return;
  }
  const q = val.toLowerCase();
  const matches = CHAT_SLASH_COMMANDS.filter(c => c.cmd.toLowerCase().startsWith(q) || c.desc.toLowerCase().includes(q.slice(1)));
  if (matches.length === 0) {
    menu.classList.remove('show');
    return;
  }
  menu.innerHTML = matches.map((c, idx) => `
    <button type="button" class="chat-slash-item" onclick="selectSlashCommand(${CHAT_SLASH_COMMANDS.indexOf(c)})">
      <span class="chat-slash-cmd">${escHtml(c.cmd.trim())}</span>
      <span class="chat-slash-desc">${escHtml(c.desc)}</span>
    </button>
  `).join('');
  menu.classList.add('show');
}

function selectSlashCommand(index) {
  const item = CHAT_SLASH_COMMANDS[index];
  const input = document.getElementById('chatInput');
  const menu = document.getElementById('chatSlashMenu');
  if (menu) menu.classList.remove('show');
  if (!item || !input) return;
  if (item.autoSend) {
    input.value = '';
    sendChatMessage(item.cmd.trim());
  } else {
    input.value = item.cmd;
    input.focus();
  }
}

function formatBytes(bytes) {
  if (!bytes || bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

async function initChatbot() {
  fetchChatReminders();
  renderInitialBotMessage();
}

async function fetchChatReminders() {
  const badge = document.getElementById('chatBadge');
  if (!badge) return;
  if (!authToken) {
    badge.style.display = 'none';
    return;
  }
  try {
    const res = await fetch('/api/chat/reminders', {
      headers: { Authorization: `Bearer ${authToken}` }
    });
    if (res.ok) {
      const data = await res.json();
      const count = (data.overdueCount || 0) + (data.todayCount || 0) + (data.urgentCount || 0);
      if (count > 0) {
        badge.textContent = count > 9 ? '9+' : count;
        badge.style.display = 'flex';
        badge.title = `${data.overdueCount} overdue tasks, ${data.todayCount} tasks due today!`;
      } else {
        badge.style.display = 'none';
      }
    }
  } catch (err) {}
}

function toggleChatWindow() {
  const win = document.getElementById('chatWindow');
  isChatOpen = !isChatOpen;
  if (isChatOpen) {
    win.classList.add('open');
    if (chatMessagesHistory.length === 0) {
      renderInitialBotMessage();
    }
    setTimeout(() => {
      const input = document.getElementById('chatInput');
      if (input) input.focus();
    }, 200);
  } else {
    win.classList.remove('open');
  }
}

function renderInitialBotMessage() {
  const name = currentUser ? currentUser.name : 'there';
  const welcomeText = currentUser
    ? `Hello **${name}**! 👋 I am your **CloudBoard AI Assistant** 🤖✨.\n\nType \`/\` or tap 🎙️ to **plan your day**, **create/complete tasks**, **check in habits**, **log water/sleep/exercise**, or **launch Pomodoro**!`
    : `Hello! 👋 I am the **CloudBoard AI Assistant** 🤖.\n\nPlease sign in so I can assist you with tasks, habits, wellness tracking, and file retrieval!`;

  chatMessagesHistory = [
    {
      sender: 'bot',
      text: welcomeText,
      suggestions: [
        '🗓️ Plan my day',
        '🔴 Urgent & Overdue',
        '🔥 My Habits',
        '💚 My Health Status',
        '⏱️ Start 25m focus'
      ],
      documents: [],
      quickActions: []
    }
  ];
  renderChatMessages();
}

function renderChatMessages() {
  const container = document.getElementById('chatMessages');
  if (!container) return;

  container.innerHTML = chatMessagesHistory.map((msg, idx) => {
    const isBot = msg.sender === 'bot';
    let formattedText = formatChatMessageText(msg.text);

    let docsHtml = '';
    if (msg.documents && msg.documents.length > 0) {
      docsHtml = `<div style="margin-top:8px; display:flex; flex-direction:column; gap:6px;">` +
        msg.documents.map(d => `
          <a href="${d.fileUrl}" target="_blank" download class="chat-doc-card">
            <span class="chat-doc-icon">📄</span>
            <div style="flex:1; min-width:0;">
              <div class="chat-doc-name">${escHtml(d.fileName)}</div>
              <div class="chat-doc-meta">${formatBytes(d.fileSize)} • Task: ${escHtml(d.taskTitle || '')}</div>
            </div>
            <span style="font-size:12px; color:var(--primary); font-weight:700;">Download ⬇</span>
          </a>
        `).join('') +
        `</div>`;
    }

    let quickActionsHtml = '';
    if (isBot && msg.quickActions && msg.quickActions.length > 0) {
      quickActionsHtml = `<div class="chat-quick-actions">` +
        msg.quickActions.map(a => `<button type="button" class="chat-action-btn" onclick="handleChipClick('${escHtml(a.command).replace(/'/g, '&#39;')}')">${escHtml(a.label)}</button>`).join('') +
        `</div>`;
    }

    let ttsBtnHtml = '';
    if (isBot && !msg.isLoading && window.speechSynthesis) {
      ttsBtnHtml = `<div class="chat-bubble-tools"><button type="button" class="chat-tts-btn" onclick="speakChatText(chatMessagesHistory[${idx}]?.text)" title="Read aloud">🔊 Listen</button></div>`;
    }

    let suggHtml = '';
    if (isBot && msg.suggestions && msg.suggestions.length > 0 && idx === chatMessagesHistory.length - 1) {
      suggHtml = `<div class="chat-suggestions">` +
        msg.suggestions.map(s => `<button type="button" class="chat-chip" onclick="handleChipClick('${escHtml(s).replace(/'/g, '&#39;')}')">${escHtml(s)}</button>`).join('') +
        `</div>`;
    }

    return `
      <div class="chat-msg ${msg.sender}">
        <div class="chat-bubble">
          ${formattedText}
          ${docsHtml}
          ${quickActionsHtml}
          ${ttsBtnHtml}
        </div>
      </div>
      ${suggHtml}
    `;
  }).join('');

  container.scrollTop = container.scrollHeight;
}

function formatChatMessageText(text) {
  if (!text) return '';
  let escaped = escHtml(text);
  escaped = escaped.replace(/`([^`]+)`/g, '<code style="background:rgba(15,23,42,0.08);padding:1px 5px;border-radius:4px;font-size:12px;">$1</code>');
  escaped = escaped.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
  escaped = escaped.replace(/\*(.*?)\*/g, '<em>$1</em>');
  escaped = escaped.replace(/\[(.*?)\]\((.*?)\)/g, '<a href="$2" target="_blank" style="color:var(--primary); font-weight:600; text-decoration:underline;">$1</a>');
  escaped = escaped.replace(/\n/g, '<br/>');
  return escaped;
}

function handleChipClick(text) {
  const input = document.getElementById('chatInput');
  const menu = document.getElementById('chatSlashMenu');
  if (menu) menu.classList.remove('show');
  if (input) input.value = '';
  sendChatMessage(text);
}

async function handleSendChatMessage(e) {
  if (e) e.preventDefault();
  const input = document.getElementById('chatInput');
  const menu = document.getElementById('chatSlashMenu');
  if (menu) menu.classList.remove('show');
  const text = input ? input.value.trim() : '';
  if (!text) return;
  input.value = '';
  await sendChatMessage(text);
}

async function sendChatMessage(text) {
  const recentHistory = chatMessagesHistory
    .filter(m => !m.isLoading && m.text)
    .slice(-8)
    .map(m => ({ role: m.sender === 'bot' ? 'assistant' : 'user', text: m.text }));

  chatMessagesHistory.push({
    sender: 'user',
    text
  });
  renderChatMessages();

  const sendBtn = document.getElementById('chatSendBtn');
  if (sendBtn) sendBtn.disabled = true;

  chatMessagesHistory.push({
    sender: 'bot',
    text: 'Thinking...',
    isLoading: true
  });
  renderChatMessages();

  try {
    const headers = { 'Content-Type': 'application/json' };
    if (authToken) headers['Authorization'] = `Bearer ${authToken}`;

    const res = await fetch('/api/chat/message', {
      method: 'POST',
      headers,
      body: JSON.stringify({ message: text, history: recentHistory })
    });

    chatMessagesHistory.pop(); // Remove typing indicator

    if (res.ok) {
      const data = await res.json();
      chatMessagesHistory.push({
        sender: 'bot',
        text: data.reply,
        suggestions: data.suggestions || [],
        documents: data.documents || [],
        quickActions: data.quickActions || []
      });

      if (chatAutoSpeak && data.reply) {
        speakChatText(data.reply);
      }

      // Sync UI immediately when chatbot performs a real database or UI action
      if (data.action) {
        if (data.action.type === 'task_created' || data.action.type === 'task_updated') {
          await loadTasks();
          renderMyDay();
        } else if (data.action.type === 'wellness_updated') {
          await loadWellnessToday();
          renderMyDay();
          if (document.getElementById('view-health')?.classList.contains('active')) {
            loadWellnessHistoryCharts();
          }
        } else if (data.action.type === 'habit_updated') {
          await loadHabits();
        } else if (data.action.type === 'start_focus') {
          const mins = data.action.minutes || 25;
          setPomoMode('focus', mins);
          if (!pomoRunning) togglePomoTimer();
          toast(`⏱️ Focus timer started (${mins}m)!`, 'success');
        } else if (data.action.type === 'send_digest') {
          sendDailyDigestNow();
        }
      }
    } else {
      chatMessagesHistory.push({
        sender: 'bot',
        text: 'Sorry, an error occurred while connecting to the server. Please try again!',
        suggestions: ['🗓️ Plan my day', '🔴 Urgent & Overdue']
      });
    }
  } catch (err) {
    chatMessagesHistory.pop(); // Remove typing indicator
    chatMessagesHistory.push({
      sender: 'bot',
      text: 'Unable to connect to the server. Please check your network connection!',
      suggestions: []
    });
  } finally {
    if (sendBtn) sendBtn.disabled = false;
    renderChatMessages();
    fetchChatReminders();
  }
}
