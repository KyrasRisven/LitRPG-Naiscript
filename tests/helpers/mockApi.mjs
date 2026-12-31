export const VALID_NAISCRIPT_WIDGETS = new Set([
  'sidebarPanel',
  'scriptPanel',
  'column',
  'row',
  'container',
  'collapsibleSection',
  'text',
  'button',
  'textInput',
  'multilineTextInput',
  'checkboxInput',
  'sliderInput',
]);

export function collectUiNodes(root, out = []) {
  if (!root || typeof root !== 'object') return out;
  if (Array.isArray(root)) {
    for (const item of root) collectUiNodes(item, out);
    return out;
  }
  if (typeof root.type === 'string') out.push(root);
  if (Array.isArray(root.content)) collectUiNodes(root.content, out);
  return out;
}

export function createMockApi(opts = {}) {
  const storage = new Map(Object.entries(opts.initialStorage || {}));
  const categories = [...(opts.categories || [{ id: 'cat-db', name: 'LitRPG Database', enabled: true }])];
  const entries = [...(opts.entries || [])];
  const hooks = new Map();
  const uiUpdates = [];
  const toasts = [];
  const messages = [];
  const logs = [];
  const errors = [];
  const clipboardWrites = [];
  const permissionRequests = [];
  const generateCalls = [];
  let editorGenerateCalls = 0;
  let clipboardGranted = false;
  let storyEditGranted = opts.storyEditGranted ?? true;
  let documentEditGranted = opts.documentEditGranted ?? true;
  let lorebookEditGranted = opts.lorebookEditGranted ?? true;
  let anText = opts.an || '';
  let memoryText = opts.memory || '';
  let docText = opts.document || '';
  let shardReadCount = 0;
  let uuidSeq = 1;

  const api = {
    v1: {
      uuid: () => `uuid-${uuidSeq++}`,
      log: (...args) => logs.push(args.join(' ')),
      error: (...args) => errors.push(args.join(' ')),
      storyStorage: {
        get: async (k) => storage.get(k),
        set: async (k, v) => { storage.set(k, v); },
        remove: async (k) => { storage.delete(k); },
      },
      an: {
        get: async () => anText,
        set: async (v) => {
          if (opts.enforceStoryEdit && !storyEditGranted) throw new Error('Missing required permission: storyEdit');
          anText = String(v ?? '');
        },
      },
      memory: {
        get: async () => memoryText,
        set: async (v) => {
          if (opts.enforceStoryEdit && !storyEditGranted) throw new Error('Missing required permission: storyEdit');
          memoryText = String(v ?? '');
        },
      },
      document: {
        get: async () => docText,
        set: async (v) => {
          if (opts.enforceDocumentEdit && !documentEditGranted) throw new Error('Missing required permission: documentEdit');
          docText = String(v ?? '');
        },
        scan: async (cb) => {
          const parts = docText ? docText.split('\n') : [];
          const sections = parts.map((text, idx) => ({
            text,
            origin: [],
            formatting: [],
            source: undefined,
            id: idx + 1,
          }));
          if (typeof cb === 'function') {
            for (let i = 0; i < sections.length; i++) cb(sections[i].id, sections[i], i);
          }
          return sections;
        },
        append: async (text) => {
          if (opts.enforceDocumentEdit && !documentEditGranted) throw new Error('Missing required permission: documentEdit');
          const chunk = String(text ?? '');
          docText = docText.trim() ? `${docText.trimEnd()}\n\n${chunk}` : chunk;
        },
        appendParagraph: async (sec) => {
          if (opts.enforceDocumentEdit && !documentEditGranted) throw new Error('Missing required permission: documentEdit');
          const chunk = String(sec?.text ?? '');
          docText = docText.trim() ? `${docText.trimEnd()}\n\n${chunk}` : chunk;
        },
      },
      ...(opts.disableEditorGenerate
        ? {}
        : {
            editor: {
              generate: async () => {
                editorGenerateCalls++;
              },
            },
          }),
      lorebook: {
        categories: async () => categories.map((c) => ({ ...c })),
        createCategory: async (cat) => {
          if (opts.enforceLorebookEdit && !lorebookEditGranted) throw new Error('Missing required permission: lorebookEdit');
          const id = cat.id || api.v1.uuid();
          const saved = { ...cat, id };
          categories.push(saved);
          return opts.createCategoryReturnsObject ? { ...saved } : id;
        },
        entries: async () => entries.map((e) => ({ ...e })),
        readEntry: async (name) => {
          if (typeof name === 'string' && name.includes('[')) shardReadCount++;
          return entries.find((e) => e.displayName === name) || null;
        },
        createEntry: async (e) => {
          if (opts.enforceLorebookEdit && !lorebookEditGranted) throw new Error('Missing required permission: lorebookEdit');
          const id = e.id || api.v1.uuid();
          const saved = { ...e, id };
          entries.push(saved);
          return opts.createEntryReturnsObject ? { id } : id;
        },
        updateEntry: async (id, patch) => {
          if (opts.enforceLorebookEdit && !lorebookEditGranted) throw new Error('Missing required permission: lorebookEdit');
          const idx = entries.findIndex((e) => e.id === id);
          if (idx >= 0) entries[idx] = { ...entries[idx], ...patch };
        },
        ...(opts.supportDeleteEntry
          ? {
              deleteEntry: async (id) => {
                if (opts.enforceLorebookEdit && !lorebookEditGranted) throw new Error('Missing required permission: lorebookEdit');
                const idx = entries.findIndex((e) => e.id === id);
                if (idx >= 0) entries.splice(idx, 1);
              },
            }
          : {}),
      },
      ui: {
        update: async (extensions) => {
          if (opts.uiUpdateDelayMs) {
            await new Promise((r) => setTimeout(r, opts.uiUpdateDelayMs));
          }
          uiUpdates.push(extensions);
        },
        toast: (msg, cfg = {}) => {
          toasts.push({ msg, type: cfg.type || 'info' });
        },
      },
      permissions: {
        has: async (perm) => {
          if (perm === 'clipboardWrite') return clipboardGranted;
          if (perm === 'storyEdit') return storyEditGranted;
          if (perm === 'documentEdit') return documentEditGranted;
          if (perm === 'lorebookEdit') return lorebookEditGranted;
          return false;
        },
        request: async (perm, reason) => {
          permissionRequests.push({ perm, reason });
          if (perm === 'clipboardWrite' && opts.allowClipboard !== false) {
            clipboardGranted = true;
            return true;
          }
          if (perm === 'storyEdit' && (typeof opts.allowStoryEdit === 'function' ? opts.allowStoryEdit() : opts.allowStoryEdit !== false)) {
            storyEditGranted = true;
            return true;
          }
          if (perm === 'documentEdit' && (typeof opts.allowDocumentEdit === 'function' ? opts.allowDocumentEdit() : opts.allowDocumentEdit !== false)) {
            documentEditGranted = true;
            return true;
          }
          if (perm === 'lorebookEdit' && (typeof opts.allowLorebookEdit === 'function' ? opts.allowLorebookEdit() : opts.allowLorebookEdit !== false)) {
            lorebookEditGranted = true;
            return true;
          }
          return false;
        },
      },
      clipboard: {
        writeText: async (text) => {
          clipboardWrites.push(String(text ?? ''));
        },
      },
      ...(typeof opts.onGenerate === 'function'
        ? {
            generate: async (messages, params, cb) => {
              generateCalls.push({ messages, params });
              return await opts.onGenerate(messages, params, cb);
            },
          }
        : {}),
      messaging: {
        send: async (channel, payload) => {
          messages.push({ channel, payload });
        },
        onMessage: (cb) => {
          hooks.set('__message__', cb);
        },
      },
      hooks: {
        register: (name, cb) => {
          if (!hooks.has(name)) hooks.set(name, []);
          const list = hooks.get(name);
          if (Array.isArray(list)) list.push(cb);
        },
      },
    },
  };

  return {
    api,
    clipboardWrites,
    permissionRequests,
    generateCalls,
    state: {
      storage,
      categories,
      entries,
      uiUpdates,
      toasts,
      messages,
      logs,
      errors,
      clipboardWrites,
      permissionRequests,
      get an() { return anText; },
      get memory() { return memoryText; },
      get document() { return docText; },
      set document(v) { docText = v; },
      get editorGenerateCalls() { return editorGenerateCalls; },
      get shardReadCount() { return shardReadCount; },
      resetShardReadCount() { shardReadCount = 0; },
    },
    async triggerHook(name, params = {}) {
      const list = hooks.get(name) || [];
      let last;
      for (const cb of list) last = await cb(params);
      return last;
    },
  };
}
