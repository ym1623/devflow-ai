import { api } from '../api.js';
import { icon } from '../util.js';
import { toast, modal, confirmDialog, emptyState } from '../ui.js';

const ROLE_LABELS = { admin: '管理员', editor: '编辑', viewer: '查看' };
const ROLE_NOTES = {
  admin: '全部权限：内容、设置、用户管理与部署配置',
  editor: '内容权限：创建/编辑/渲染/发布排产，不能管理用户或改全局设置',
  viewer: '只读权限：查看项目、成片与报告，不能修改任何数据',
};

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function formatTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('zh-CN', { hour12: false });
}

export async function usersView(ctx) {
  if (ctx.state.user?.role !== 'admin') {
    return {
      html: emptyState('alert', '需要管理员权限', '用户管理仅对管理员开放。'),
    };
  }
  const { items } = await api.listUsers();
  const renderList = (users) => users.map((user) => `
    <div class="panel" style="padding:16px;display:flex;align-items:center;gap:14px;flex-wrap:wrap" data-user-row="${esc(user.id)}">
      <div style="width:38px;height:38px;border-radius:50%;background:var(--surface-2);display:flex;align-items:center;justify-content:center;font-weight:700">${esc((user.displayName || user.username).slice(0, 1).toUpperCase())}</div>
      <div style="flex:1;min-width:180px">
        <div style="font-weight:600">${esc(user.displayName || user.username)} <span style="font-weight:400;color:var(--text-2)">@${esc(user.username)}</span></div>
        <div style="font-size:12px;color:var(--text-2);margin-top:2px">最近登录：${formatTime(user.lastLoginAt)} · 创建：${formatTime(user.createdAt)}</div>
      </div>
      <span class="badge ${user.role === 'admin' ? 'badge--live' : 'badge--muted'}">${ROLE_LABELS[user.role] || user.role}</span>
      <span class="badge ${user.status === 'active' ? 'badge--ok' : 'badge--warn'}">${user.status === 'active' ? '启用' : '已停用'}</span>
      <button class="btn btn--ghost btn--sm" data-action="edit" data-id="${esc(user.id)}">${icon('edit', 'icon--sm')} 编辑</button>
      <button class="btn btn--ghost btn--sm" data-action="delete" data-id="${esc(user.id)}" ${ctx.state.user?.id === user.id ? 'disabled title="不能删除当前登录账号"' : ''}>${icon('trash', 'icon--sm')} 删除</button>
    </div>`).join('');

  const html = `
    <div class="page-head">
      <div>
        <div class="page-head__eyebrow">访问控制</div>
        <h1>用户管理</h1>
        <p>账号使用 scrypt 强哈希存储密码；登录会话 HttpOnly + SameSite，写操作带 CSRF 校验。至少保留一个启用的管理员。</p>
      </div>
      <div class="page-head__actions">
        <button class="btn btn--primary" id="user-create">${icon('plus', 'icon--sm')} 新建用户</button>
      </div>
    </div>
    <div class="stack" id="user-list" style="display:flex;flex-direction:column;gap:10px">
      ${items.length ? renderList(items) : emptyState('user', '还没有用户', '点击右上角新建账号。')}
    </div>
    <div class="panel" style="margin-top:16px;padding:16px">
      <h3 style="margin:0 0 8px">角色权限</h3>
      ${Object.entries(ROLE_NOTES).map(([role, note]) => `<div style="font-size:13px;color:var(--text-2);margin:4px 0"><b style="color:var(--text)">${ROLE_LABELS[role]}</b>：${note}</div>`).join('')}
    </div>`;

  const openUserModal = async (user = null) => {
    const isEdit = Boolean(user);
    const body = `
      <div style="display:flex;flex-direction:column;gap:14px">
        <div class="field">
          <label class="field__label">用户名 <span>3–32 位小写字母、数字、点、下划线或连字符</span></label>
          <input class="input" id="user-username" value="${isEdit ? esc(user.username) : ''}" ${isEdit ? 'disabled' : ''} autocomplete="off">
        </div>
        <div class="field">
          <label class="field__label">显示名称</label>
          <input class="input" id="user-display" value="${isEdit ? esc(user.displayName || '') : ''}" placeholder="例如：小王">
        </div>
        <div class="field">
          <label class="field__label">角色</label>
          <select class="select" id="user-role">
            ${Object.entries(ROLE_LABELS).map(([role, label]) => `<option value="${role}" ${(user?.role || 'editor') === role ? 'selected' : ''}>${label}</option>`).join('')}
          </select>
        </div>
        ${isEdit ? `<div class="field">
          <label class="field__label">状态</label>
          <select class="select" id="user-status">
            <option value="active" ${user.status === 'active' ? 'selected' : ''}>启用</option>
            <option value="disabled" ${user.status === 'disabled' ? 'selected' : ''}>停用（立即踢出会话）</option>
          </select>
        </div>` : ''}
        <div class="field">
          <label class="field__label">${isEdit ? '重置密码（留空则不修改）' : '初始密码'} <span>至少 8 位，含字母和数字</span></label>
          <input class="input" id="user-password" type="password" autocomplete="new-password" placeholder="${isEdit ? '留空保持原密码' : '至少 8 位字母+数字'}">
        </div>
      </div>`;
    const result = await modal({
      title: isEdit ? `编辑用户：${user.username}` : '新建用户',
      body,
      width: 480,
      actions: [
        { label: '取消', value: 'cancel', variant: 'ghost' },
        { label: isEdit ? '保存修改' : '创建用户', value: 'submit', variant: 'primary' },
      ],
      onMount(overlay, close) {
        const submit = overlay.querySelector('[data-modal-action="1"]');
        submit.addEventListener('click', async (event) => {
          event.stopPropagation();
          const username = overlay.querySelector('#user-username').value.trim();
          const displayName = overlay.querySelector('#user-display').value.trim();
          const role = overlay.querySelector('#user-role').value;
          const password = overlay.querySelector('#user-password').value;
          const status = isEdit ? overlay.querySelector('#user-status').value : 'active';
          if (!isEdit && !username) { toast('请输入用户名', 'error'); return; }
          if (!isEdit && !password) { toast('请输入初始密码', 'error'); return; }
          submit.disabled = true;
          try {
            if (isEdit) {
              const patch = { displayName, role, status };
              if (password) patch.password = password;
              await api.updateUser(user.id, patch);
              toast('用户已更新', 'success');
            } else {
              await api.createUser({ username, displayName, role, password });
              toast('用户已创建', 'success');
            }
            close('saved');
            ctx.refresh();
          } catch (error) {
            toast(error.message || '保存失败', 'error');
            submit.disabled = false;
          }
        });
      },
    });
    return result;
  };

  return {
    html,
    mount(root) {
      root.querySelector('#user-create')?.addEventListener('click', () => void openUserModal());
      root.querySelector('#user-list')?.addEventListener('click', async (event) => {
        const button = event.target.closest('[data-action]');
        if (!button) return;
        const user = items.find((item) => item.id === button.dataset.id);
        if (!user) return;
        if (button.dataset.action === 'edit') {
          void openUserModal(user);
        } else if (button.dataset.action === 'delete') {
          const confirmed = await confirmDialog({
            title: '删除用户',
            message: `确认删除 ${user.username}？其会话会立即失效，项目与成片不会被删除。`,
            confirmText: '删除',
            danger: true,
          });
          if (!confirmed) return;
          try {
            await api.deleteUser(user.id);
            toast('用户已删除', 'success');
            ctx.refresh();
          } catch (error) {
            toast(error.message || '删除失败', 'error');
          }
        }
      });
    },
  };
}
