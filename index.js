;(function () {
  'use strict';

  const EXT_KEY = 'smart_impersonate';
  const SI_TOKEN_KEY = '__si_impersonate_token';
  const SI_PROFILE_KEY = '__si_impersonate_profile';
  const SI_MODE_KEY = '__si_impersonate_mode';
  const I18N_PATH = './i18n/pt-br.json';

  let eventSource, event_types, extension_settings, saveSettingsDebounced;
  let SlashCommand, SlashCommandParser, ARGUMENT_TYPE, UNSET_VALUE;
  let DOMPurify, Handlebars;
  let I18N = {};

  async function loadSTModules() {
    try {
      const extMod = await import('../../../extensions.js');
      const scrMod = await import('../../../../script.js');
      const slashMod = await import('../../../slash-commands/SlashCommand.js');
      const unsetMod = await import('../../../../script.js');

      eventSource = scrMod.eventSource;
      event_types = scrMod.event_types;
      extension_settings = extMod.extension_settings;
      saveSettingsDebounced = scrMod.saveSettingsDebounced;
      SlashCommand = slashMod.SlashCommand;
      SlashCommandParser = slashMod.SlashCommandParser;
      ARGUMENT_TYPE = slashMod.ARGUMENT_TYPE;
      UNSET_VALUE = unsetMod.UNSET_VALUE ?? null;

      if (SillyTavern?.libs) {
        DOMPurify = SillyTavern.libs.DOMPurify;
        Handlebars = SillyTavern.libs.Handlebars;
      }

      try {
        const res = await fetch(I18N_PATH);
        if (res.ok) I18N = await res.json();
      } catch (_) {}

      return !!(eventSource && extension_settings && DOMPurify);
    } catch (e) {
      console.error('[SmartImpersonate] Falha ao carregar modulos ST:', e);
      return false;
    }
  }

  function t(key, replacements) {
    let str = I18N[key] || key;
    if (replacements) {
      for (const [k, v] of Object.entries(replacements)) {
        str = str.replaceAll(`{${k}}`, String(v));
      }
    }
    return str;
  }

  const DEFAULTS = Object.freeze({
    enabled: true,
    defaultProfileId: 'default',
    defaultMode: 'second',
    profiles: [
      {
        id: 'default',
        name: 'Padrao',
        connectionProfile: '',
        mode: 'second',
        prompts: { first: '', second: '', third: '' },
        sampling: { temperature: 1.0, top_p: 0.95, rep_penalty: 1.1 },
      },
    ],
    keyboardShortcut: 'Ctrl+Shift+I',
    autoImpersonate: false,
    history: [],
    stVersionOk: true,
  });

  function getSettings() {
    if (!extension_settings) return { ...DEFAULTS };
    extension_settings[EXT_KEY] = {
      ...DEFAULTS,
      ...(extension_settings[EXT_KEY] || {}),
      profiles: (extension_settings[EXT_KEY]?.profiles || DEFAULTS.profiles).map((p) => ({
        ...DEFAULTS.profiles[0],
        ...p,
        prompts: { ...DEFAULTS.profiles[0].prompts, ...(p.prompts || {}) },
        sampling: { ...DEFAULTS.profiles[0].sampling, ...(p.sampling || {}) },
      })),
    };
    return extension_settings[EXT_KEY];
  }

  function setSettings(s) {
    if (!extension_settings) return;
    extension_settings[EXT_KEY] = s;
    saveSettingsDebounced && saveSettingsDebounced();
  }

  function escapeHtml(str) {
    if (!str) return '';
    try {
      if (DOMPurify) return DOMPurify.sanitize(str, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] });
    } catch (_) {}
    return String(str).replace(/[&<>"]/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  }

  function generateToken() {
    return 'si_' + Math.random().toString(36).slice(2, 10) + '_' + Date.now();
  }

  function toast(msg, type = 'info', dur = 3000) {
    try {
      if (type === 'error') toastr.error(msg, undefined, { timeOut: dur, closeButton: true });
      else if (type === 'success') toastr.success(msg, undefined, { timeOut: dur, closeButton: true });
      else toastr.info(msg, undefined, { timeOut: dur, closeButton: true });
    } catch (_) {}
  }

  function fillTemplate(template, chat) {
    const ctx = SillyTavern.getContext();
    const user = ctx?.name1 || 'User';
    const char = ctx?.name2 || 'Character';
    const last = [...chat].reverse().find((m) => m.role === 'user');
    const msg = last?.content || '';
    const map = { user, char, last_user_message: msg, message: msg };
    let out = template;
    for (const [k, v] of Object.entries(map)) out = out.replaceAll(`{{${k}}}`, v);
    return out;
  }

  const menuInjected = { value: false };

  function buildProfileSubmenu() {
    const s = getSettings();
    if (!s.enabled || !s.profiles.length) return null;
    const items = s.profiles.map((p) => {
      const star = p.id === s.defaultProfileId ? '★ ' : '';
      const sub = p.connectionProfile
        ? `<span style="font-size:0.7em;color:#888;">→ ${escapeHtml(p.connectionProfile)}</span>`
        : '';
      return `<div class="si_context_menu_item" data-si-profile="${escapeHtml(p.id)}">
          <span class="si_emoji_small">🎭</span>
          <span>${escapeHtml(star + p.name)}</span>${sub}</div>`;
    }).join('');
    const more = s.profiles.length > 3
      ? `<div class="si_context_menu_item" data-si-action="open-settings"><span>⚙️ Configurar profiles…</span></div>`
      : '';
    return `<div id="si_submenu" style="padding:4px 0;border-top:1px solid #333;margin-top:4px;">
      <div style="padding:5px 12px;font-size:0.75em;color:#888;text-transform:uppercase;letter-spacing:0.5px;">${t('si_context_menu_subtitle')}</div>${items}${more}</div>`;
  }

  function injectContextMenu() {
    if (menuInjected.value) return;
    document.addEventListener('pointerdown', (e) => {
      const menu = document.querySelector('#context-menu, .context-menu, #right-click-menu');
      if (!menu || menu.querySelector('#si_submenu')) return;
      const html = buildProfileSubmenu();
      if (!html) return;
      const section = menu.querySelector('.menu_button')?.closest('.menu_content') || menu;
      const wrapper = document.createElement('div');
      wrapper.innerHTML = html;
      section.appendChild(wrapper.firstElementChild);

      wrapper.querySelectorAll('[data-si-profile]').forEach((el) => {
        el.addEventListener('click', (ev) => {
          ev.stopPropagation();
          triggerImpersonation(el.getAttribute('data-si-profile'));
          (menu.style || {}).display = 'none';
        });
      });
      wrapper.querySelectorAll('[data-si-action="open-settings"]').forEach((el) => {
        el.addEventListener('click', (ev) => {
          ev.stopPropagation();
          (menu.style || {}).display = 'none';
          document.querySelector('#extensions_toggle, [data-action="extensions"]')?.click();
        });
      });
    }, true);
    menuInjected.value = true;
  }

  async function triggerImpersonation(profileId) {
    const s = getSettings();
    if (!s.enabled) return toast('Smart Impersonate esta desativado.', 'warn');
    const profile = s.profiles.find((p) => p.id === profileId) || s.profiles[0];
    if (!profile) return toast('Profile nao encontrado.', 'error');
    const mode = profile.mode || s.defaultMode || 'second';
    const token = generateToken();
    const ctx = SillyTavern.getContext();

    if (ctx?.variables?.local) {
      ctx.variables.local.set(SI_TOKEN_KEY, token);
      ctx.variables.local.set(SI_PROFILE_KEY, profile.id);
      ctx.variables.local.set(SI_MODE_KEY, mode);
    }

    try {
      if (typeof ctx?.sendImpersonate === 'function') await ctx.sendImpersonate();
      else if (typeof ctx?.generateRaw === 'function') await ctx.generateRaw('', { type: 'impersonate' });
      else ctx?.generate?.();
      toast(t('si_impersonate_success', { profile: profile.name }));
      const hist = { profileId: profile.id, profileName: profile.name, mode, timestamp: Date.now(), chatId: ctx?.getCurrentChatId?.() };
      setSettings({ ...s, history: [hist, ...(s.history || [])].slice(0, 100) });
    } catch (err) {
      console.error('[SmartImpersonate]', err);
      toast(t('si_impersonate_error', { error: err?.message || String(err) }), 'error', 5000);
    } finally {
      setTimeout(() => {
        const c = SillyTavern.getContext();
        c?.variables?.local?.del(SI_TOKEN_KEY);
        c?.variables?.local?.del(SI_PROFILE_KEY);
        c?.variables?.local?.del(SI_MODE_KEY);
      }, 3000);
    }
  }

  function readSiState() {
    const ctx = SillyTavern.getContext();
    if (!ctx?.variables?.local) return {};
    return {
      token: ctx.variables.local.get(SI_TOKEN_KEY),
      profileId: ctx.variables.local.get(SI_PROFILE_KEY),
      mode: ctx.variables.local.get(SI_MODE_KEY),
    };
  }

  window.SmartImpersonateInterceptor = async function SmartImpersonateInterceptor(chat, maxContext, abort, type) {
    if (abort?.signal?.aborted) return chat;
    const s = getSettings();
    if (!s.enabled || type !== 'impersonate') return chat;
    const { token, profileId, mode } = readSiState();
    if (!token) return chat;

    const profile = s.profiles.find((p) => p.id === profileId) || s.profiles[0];
    if (!profile) return chat;
    const effectiveMode = mode || profile.mode || 'second';
    const template = profile.prompts?.[effectiveMode] || profile.prompts?.second || '';

    if (s.stVersionOk && profile.connectionProfile) {
      try {
        const ctx = SillyTavern.getContext();
        ctx?.SlashCommandParser?.getCommand('profile-genstream')?.callback?.([], profile.connectionProfile)?.catch(() => {});
      } catch (_) {}
    }

    if (template.trim()) {
      const filled = fillTemplate(template, chat, effectiveMode);
      chat.splice(chat.length - 1, 0, {
        role: 'system', name: 'system', content: filled, is_system: true,
        extra: { source: EXT_KEY, profile_id: profile.id, impersonate_token: token },
      });
    }

    if (profile.sampling) {
      const { temperature, top_p, rep_penalty } = profile.sampling;
      if (temperature != null && temperature !== 1.0) {
        chat.splice(chat.length - 1, 0, {
          role: 'system', name: 'system',
          content: `[Sampling: temperature=${temperature}, top_p=${top_p ?? 'default'}, rep_penalty=${rep_penalty ?? 'default'}]\nRespeite estes parametros de amostragem.`,
          is_system: true, extra: { source: EXT_KEY, type: 'sampling_hint' },
        });
      }
    }
    return chat;
  };

  function registerSlashCommands() {
    if (!SlashCommand || !SlashCommandParser || !ARGUMENT_TYPE) return;
    const add = (name, desc, posArgs, namedArgs, cb) => {
      SlashCommandParser.addCommandObject(new SlashCommand(name, desc, posArgs, namedArgs, cb));
    };

    add('si-impersonate', 'Smart Impersonate: personifica usando um profile configurado.',
      [
        new SlashCommandArgument('profile', 'Nome ou ID do profile', ARGUMENT_TYPE.STRING, false),
        new SlashCommandArgument('mode', 'Modo: first|second|third', ARGUMENT_TYPE.STRING, false),
      ],
      [],
      async (args) => {
        const profileId = args?.profile;
        const mode = args?.mode;
        if (!profileId) {
          const s = getSettings();
          triggerImpersonation(s.defaultProfileId);
          return `Personificando com profile padrao: ${s.defaultProfileId}`;
        }
        if (mode && ['first', 'second', 'third'].includes(mode)) {
          const s = getSettings();
          const p = s.profiles.find((x) => x.id === profileId);
          if (p) { p.mode = mode; setSettings(s); }
        }
        triggerImpersonation(profileId);
        return `Personificando com profile: ${profileId}${mode ? ' (modo: ' + mode + ')' : ''}`;
      }
    );

    add('si-profile-list', 'Lista todos os profiles de impersonation.', [], [],
      async () => {
        const s = getSettings();
        return s.profiles.map((p) => `${p.id === s.defaultProfileId ? '★ ' : ''}${p.name} → ${p.connectionProfile || '(profile ST atual)'} [${p.mode}]`).join('\n') || '(vazio)';
      }
    );

    add('si-profile-create', 'Cria um novo profile de impersonation.',
      [new SlashCommandArgument('name', 'Nome do profile', ARGUMENT_TYPE.STRING, true)], [],
      async (args) => {
        const name = args?.name || 'Profile ' + Date.now();
        const s = getSettings();
        const id = 'si_' + name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
        if (s.profiles.find((p) => p.id === id || p.name === name)) return '❌ "' + name + '" ja existe.';
        s.profiles.push({
          id, name, connectionProfile: '', mode: s.defaultMode || 'second',
          prompts: { first: '', second: '', third: '' },
          sampling: { ...DEFAULTS.profiles[0].sampling },
        });
        setSettings(s);
        return '✅ Profile "' + name + '" criado! Use /si-impersonate ' + id;
      }
    );

    add('si-profile-delete', 'Exclui um profile de impersonation.',
      [new SlashCommandArgument('id', 'ID do profile', ARGUMENT_TYPE.STRING, true)], [],
      async (args) => {
        const id = args?.id;
        if (!id) return 'Uso: /si-profile-delete <id>';
        const s = getSettings();
        const idx = s.profiles.findIndex((p) => p.id === id);
        if (idx < 0) return '❌ "' + id + '" nao encontrado.';
        const removed = s.profiles.splice(idx, 1)[0];
        if (s.defaultProfileId === id) s.defaultProfileId = s.profiles[0]?.id || 'default';
        setSettings(s);
        return '✅ Profile "' + removed.name + '" excluido.';
      }
    );
  }

  function buildSettingsUI() {
    const s = getSettings();
    const profilesRows = s.profiles.map((p) => `
      <div class="si_profile_card ${p.id === s.defaultProfileId ? 'is_default' : ''}" data-id="${p.id}">
        <div class="si_profile_info">
          <div class="si_profile_name">${escapeHtml(p.name)} ${p.id === s.defaultProfileId ? '<span style="color:#5b9bd5;font-size:0.8em;">★ padrao</span>' : ''}</div>
          <div class="si_profile_model">${escapeHtml(p.connectionProfile) || 'Profile ST atual'}</div>
          <div class="si_profile_mode">${t('si_mode_' + p.mode)}</div>
        </div>
        <button class="si_btn sm si_btn_edit" data-id="${p.id}">✏️</button>
        <button class="si_btn sm si_btn_default" data-id="${p.id}" ${p.id === s.defaultProfileId ? 'disabled' : ''}>★</button>
        <button class="si_btn sm danger si_btn_delete" data-id="${p.id}" ${s.profiles.length <= 1 ? 'disabled' : ''}>✕</button>
      </div>`).join('');

    return `
    <div id="si_panel">
      <h3><span class="si_emoji">🎭</span> ${t('si_si_settings_title')}</h3>
      <div class="si_toggle_wrapper">
        <input type="checkbox" id="si_enabled" class="si_toggle" ${s.enabled ? 'checked' : ''} />
        <div><label for="si_enabled">${t('si_enabled')}</label>
          <div class="si_toggle_description">${t('si_enabled_desc')}</div></div>
      </div>
      <div class="si_field_group_full">
        <div class="si_field_row">
          <div class="si_field_group">
            <label class="si_label">${t('si_default_profile')}</label>
            <select id="si_default_profile" class="si_select">
              ${s.profiles.map((p) => `<option value="${p.id}" ${p.id === s.defaultProfileId ? 'selected' : ''}>${p.name}</option>`).join('')}
            </select>
          </div>
          <div class="si_field_group">
            <label class="si_label">${t('si_default_mode')}</label>
            <select id="si_default_mode" class="si_select">
              ${['first','second','third'].map((m) => `<option value="${m}" ${s.defaultMode === m ? 'selected' : ''}>${t('si_mode_' + m)}</option>`).join('')}
            </select>
          </div>
          <div class="si_field_group">
            <label class="si_label">${t('si_shortcut')}</label>
            <input type="text" id="si_shortcut" class="si_input" value="${escapeHtml(s.keyboardShortcut || '')}" placeholder="Ex: Ctrl+Shift+I" />
          </div>
        </div>
        <div class="si_toggle_wrapper" style="margin-top:8px;">
          <input type="checkbox" id="si_auto_impersonate" class="si_toggle" ${s.autoImpersonate ? 'checked' : ''} />
          <div><label for="si_auto_impersonate">${t('si_auto_impersonate')}</label>
            <div class="si_toggle_description">${t('si_auto_impersonate_desc')}</div></div>
        </div>
      </div>
      <div class="si_field_group_full">
        <h3 style="margin-bottom:10px;">⚙️ ${t('si_manage_profiles')}</h3>
        <div id="si_profiles_list">${profilesRows || '<div style="color:#888;font-size:0.85em;padding:12px;">' + t('si_no_profiles') + '</div>'}</div>
        <button id="si_create_profile" class="si_btn primary" style="margin-top:10px;">＋ ${t('si_create')}</button>
      </div>
      <div id="si_editor" class="si_field_group_full" style="display:none;">
        <h3 id="si_editor_title">✏️ ${t('si_manage_profiles')}</h3>
        <input type="hidden" id="si_edit_id" value="" />
        <div class="si_field_row">
          <div class="si_field_group"><label class="si_label">${t('si_profile_name')}</label><input type="text" id="si_edit_name" class="si_input" /></div>
          <div class="si_field_group"><label class="si_label">${t('si_connection_profile')}</label><input type="text" id="si_edit_connection" class="si_input" list="si_st_profiles_list" /></div>
          <div class="si_field_group"><label class="si_label">${t('si_mode_label')}</label><select id="si_edit_mode" class="si_select">
            <option value="first">1ª Pessoa</option><option value="second" selected>2ª Pessoa</option><option value="third">3ª Pessoa</option>
          </select></div>
        </div>
        <div class="si_field_group"><label class="si_label">Prompt 1ª pessoa</label><textarea id="si_edit_prompt_first" class="si_textarea" rows="3"></textarea></div>
        <div class="si_field_group"><label class="si_label">Prompt 2ª pessoa</label><textarea id="si_edit_prompt_second" class="si_textarea" rows="3"></textarea></div>
        <div class="si_field_group"><label class="si_label">Prompt 3ª pessoa</label><textarea id="si_edit_prompt_third" class="si_textarea" rows="3"></textarea></div>
        <div class="si_field_group_full" style="background:#1e1f22;border-radius:8px;">
          <label class="si_label">${t('si_sampling')}</label>
          <div class="si_field_row">
            <div class="si_field_group"><label class="si_label" style="font-size:0.7em;">Temp</label><input type="number" id="si_edit_temp" class="si_input" step="0.05" value="1.0" /></div>
            <div class="si_field_group"><label class="si_label" style="font-size:0.7em;">Top-P</label><input type="number" id="si_edit_topp" class="si_input" step="0.05" value="0.95" /></div>
            <div class="si_field_group"><label class="si_label" style="font-size:0.7em;">Rep Penalty</label><input type="number" id="si_edit_rep" class="si_input" step="0.1" value="1.1" /></div>
            <div class="si_field_group" style="display:flex;align-items:flex-end;"><button id="si_reset_sampling" class="si_btn sm">Reset</button></div>
          </div>
        </div>
        <div class="si_field_group"><label class="si_label">Preview</label><div id="si_preview_box" class="si_textarea" style="min-height:60px;background:#111;color:#c9d1d9;font-family:monospace;">Selecione um modo para ver o preview…</div></div>
        <div style="display:flex;gap:10px;margin-top:14px;">
          <button id="si_save_profile" class="si_btn primary">${t('si_save')}</button>
          <button id="si_cancel_edit" class="si_btn">${t('si_cancel')}</button>
        </div>
      </div>
      <div class="si_separator"></div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <h3 style="margin:0;">📋 ${t('si_history')}</h3>
        <button id="si_clear_history" class="si_btn sm danger">${t('si_clear_history')}</button>
      </div>
      <div id="si_history_list" style="max-height:200px;overflow-y:auto;">
        ${s.history.length === 0 ? '<div style="color:#888;">' + t('si_no_history') + '</div>' : s.history.map((h) => '<div style="font-size:0.8em;padding:6px;border-bottom:1px solid #2a2b30;">🎭 ' + escapeHtml(h.profileName) + ' [' + h.mode + '] <span style="color:#666;float:right;">' + new Date(h.timestamp).toLocaleTimeString() + '</span></div>').join('')}
      </div>
    </div>`;
  }

  function setupSettingsUI() {
    const container = document.querySelector('#extensions_settings, #extensions_settings2');
    if (!container) return;
    document.getElementById('si_panel')?.remove();
    container.insertAdjacentHTML('beforeend', buildSettingsUI());
    bindSettingsEvents();
  }

  function bindSettingsEvents() {
    const $ = (sel) => document.querySelector(sel);

    $('#si_enabled')?.addEventListener('input', function () { const s = getSettings(); s.enabled = this.checked; setSettings(s); });
    $('#si_default_profile')?.addEventListener('change', function () { const s = getSettings(); s.defaultProfileId = this.value; setSettings(s); });
    $('#si_default_mode')?.addEventListener('change', function () { const s = getSettings(); s.defaultMode = this.value; setSettings(s); });
    $('#si_shortcut')?.addEventListener('change', function () { const s = getSettings(); s.keyboardShortcut = this.value.trim(); setSettings(s); });
    $('#si_auto_impersonate')?.addEventListener('input', function () { const s = getSettings(); s.autoImpersonate = this.checked; setSettings(s); });

    document.querySelectorAll('.si_btn_edit').forEach((btn) => openProfileEditor(btn.getAttribute('data-id')));
    document.querySelectorAll('.si_btn_default').forEach((btn) => {
      btn.addEventListener('click', () => { const s = getSettings(); s.defaultProfileId = btn.getAttribute('data-id'); setSettings(s); setupSettingsUI(); });
    });
    document.querySelectorAll('.si_btn_delete').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!confirm(t('si_confirm_delete'))) return;
        const s = getSettings();
        const id = btn.getAttribute('data-id');
        s.profiles = s.profiles.filter((p) => p.id !== id);
        if (s.defaultProfileId === id) s.defaultProfileId = s.profiles[0]?.id || 'default';
        setSettings(s); setupSettingsUI(); toast(t('si_profile_deleted'), 'success');
      });
    });

    $('#si_create_profile')?.addEventListener('click', () => openProfileEditor(null));
    $('#si_save_profile')?.addEventListener('click', saveProfileFromEditor);
    $('#si_cancel_edit')?.addEventListener('click', () => { const e = document.getElementById('si_editor'); if (e) e.style.display = 'none'; });
    $('#si_reset_sampling')?.addEventListener('click', () => {
      const s = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
      s('si_edit_temp', 1.0); s('si_edit_topp', 0.95); s('si_edit_rep', 1.1);
    });

    document.querySelectorAll('#si_editor .si_mode_badge').forEach((b) => {
      b.addEventListener('click', () => {
        document.querySelectorAll('#si_editor .si_mode_badge').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        const sel = document.getElementById('si_edit_mode');
        if (sel) sel.value = b.getAttribute('data-mode');
        updatePreview();
      });
    });

    ['si_edit_prompt_first', 'si_edit_prompt_second', 'si_edit_prompt_third'].forEach((id) => {
      document.getElementById(id)?.addEventListener('input', updatePreview);
    });

    $('#si_clear_history')?.addEventListener('click', () => { const s = getSettings(); s.history = []; setSettings(s); setupSettingsUI(); });
  }

  function openProfileEditor(profileId) {
    const s = getSettings();
    const editor = document.getElementById('si_editor');
    if (!editor) return;
    let profile = profileId ? s.profiles.find((p) => p.id === profileId) : null;
    if (!profile) {
      profile = {
        id: 'si_' + Date.now(), name: '', connectionProfile: '',
        mode: s.defaultMode || 'second',
        prompts: { first: '', second: '', third: '' },
        sampling: { ...DEFAULTS.profiles[0].sampling },
      };
    }
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v ?? ''; };
    set('si_edit_id', profile.id);
    set('si_edit_name', profile.name);
    set('si_edit_connection', profile.connectionProfile);
    set('si_edit_mode', profile.mode);
    set('si_edit_prompt_first', profile.prompts?.first);
    set('si_edit_prompt_second', profile.prompts?.second);
    set('si_edit_prompt_third', profile.prompts?.third);
    if (profile.sampling) {
      set('si_edit_temp', profile.sampling.temperature);
      set('si_edit_topp', profile.sampling.top_p);
      set('si_edit_rep', profile.sampling.rep_penalty);
    }
    document.querySelectorAll('#si_editor .si_mode_badge').forEach((b) => b.classList.toggle('active', b.getAttribute('data-mode') === profile.mode));
    editor.style.display = 'block';
    updatePreview();
  }

  function updatePreview() {
    const box = document.getElementById('si_preview_box');
    if (!box) return;
    const mode = document.getElementById('si_edit_mode')?.value || 'second';
    const prompts = {
      first: document.getElementById('si_edit_prompt_first')?.value || '',
      second: document.getElementById('si_edit_prompt_second')?.value || '',
      third: document.getElementById('si_edit_prompt_third')?.value || '',
    };
    box.textContent = fillTemplate(prompts[mode] || '', [{ role: 'user', content: 'Olá, tudo bem?' }]) || '(vazio)';
  }

  function saveProfileFromEditor() {
    const s = getSettings();
    const id = document.getElementById('si_edit_id')?.value;
    const name = document.getElementById('si_edit_name')?.value?.trim();
    if (!name) return toast('Nome do profile e obrigatorio.', 'error');
    const existing = s.profiles.find((p) => p.id === id);
    const profileData = {
      id, name,
      connectionProfile: document.getElementById('si_edit_connection')?.value?.trim() || '',
      mode: document.getElementById('si_edit_mode')?.value || 'second',
      prompts: {
        first: document.getElementById('si_edit_prompt_first')?.value || '',
        second: document.getElementById('si_edit_prompt_second')?.value || '',
        third: document.getElementById('si_edit_prompt_third')?.value || '',
      },
      sampling: {
        temperature: parseFloat(document.getElementById('si_edit_temp')?.value) || 1.0,
        top_p: parseFloat(document.getElementById('si_edit_topp')?.value) || 0.95,
        rep_penalty: parseFloat(document.getElementById('si_edit_rep')?.value) || 1.1,
      },
    };
    if (existing) Object.assign(existing, profileData);
    else s.profiles.push(profileData);
    setSettings(s);
    const editor = document.getElementById('si_editor');
    if (editor) editor.style.display = 'none';
    setupSettingsUI();
    toast(existing ? t('si_profile_updated') : t('si_profile_created'), 'success');
  }

  function setupKeyboardShortcut() {
    const shortcut = getSettings().keyboardShortcut || 'Ctrl+Shift+I';
    if (!shortcut) return;
    document.addEventListener('keydown', (e) => {
      const parts = shortcut.toLowerCase().split('+');
      const ctrl = parts.includes('ctrl');
      const alt = parts.includes('alt');
      const shift = parts.includes('shift');
      const key = parts[parts.length - 1];
      const mods = (ctrl ? e.ctrlKey || e.metaKey : true) && (shift ? e.shiftKey : true) && (alt ? e.altKey : true);
      if (mods && (!key || e.key.toLowerCase() === key)) {
        e.preventDefault();
        triggerImpersonation(getSettings().defaultProfileId);
      }
    });
  }

  let autoLock = false;
  function setupAutoImpersonate() {
    if (!getSettings().autoImpersonate || !eventSource || !event_types) return;
    eventSource.on(event_types.MESSAGE_SENT, async () => {
      if (autoLock) return;
      autoLock = true;
      try { await new Promise((r) => setTimeout(r, 300)); triggerImpersonation(getSettings().defaultProfileId); } catch (_) {}
      setTimeout(() => { autoLock = false; }, 2000);
    });
  }

  async function init() {
    const ok = await loadSTModules();
    console.log('[SmartImpersonate] init — modulos ST: ' + ok);
    if (!ok) return toast('[SmartImpersonate] Falha ao carregar modulos.', 'error', 5000);

    try {
      const ver = SillyTavern?.version || 'unknown';
      const s = getSettings();
      s.stVersionOk = ver !== 'unknown' && ver >= '1.18.0';
      if (!s.stVersionOk) console.warn('[SmartImpersonate] ST < 1.18 — /profile-genstream indisponivel.');
      setSettings(s);
    } catch (_) {}

    injectContextMenu();
    registerSlashCommands();
    setupKeyboardShortcut();
    setupAutoImpersonate();

    const injectUI = () => setupSettingsUI();
    if (eventSource && event_types) {
      eventSource.once(event_types.APP_READY, () => { injectUI(); console.log('[SmartImpersonate] UI injectada.'); });
      eventSource.on(event_types.SETTINGS_UPDATED, () => setTimeout(injectUI, 200));
    } else {
      setTimeout(injectUI, 1000);
    }
    toast('🎭 Smart Impersonate carregada. Clique direito nas suas mensagens.', 4000);
    console.log('[SmartImpersonate] Pronto.');
  }

  if (typeof window.registerExtension === 'function') window.registerExtension(EXT_KEY, { init });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(init, 600));
  else setTimeout(init, 600);

  window.SmartImpersonate = { getSettings, triggerImpersonation, fillTemplate, escapeHtml, EXT_KEY };
})();
