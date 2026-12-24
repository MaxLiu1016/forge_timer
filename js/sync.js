// 負重與運動紀錄自動同步：把整份紀錄寫進 GitHub repo 的一個分支，讓每天排菜單的 Claude 讀得到
//
// - 用 GitHub Contents API，直接從手機打 api.github.com（有 CORS），不需要後端
// - token 是使用者自己建的 fine-grained token，只存在這台手機的 localStorage，
//   不放進 repo、不進「匯出 JSON」
// - 寫到獨立分支（預設 training-log），不會觸發 main 的部署
// - 只有這台手機會寫，所以每次整份覆蓋，歷史交給 git commit

const KEY = 'forge.sync.v1';
const API = 'https://api.github.com';

// 兩份紀錄各自一個檔，各自記有沒有還沒傳的變動
const FILES = {
  loads: { path: 'logs/loads.json', label: '負重紀錄' },
  workouts: { path: 'logs/workouts.json', label: '運動紀錄' },
};

const defaults = () => ({ token: '', repo: 'MaxLiu1016/forge_timer', branch: 'training-log', dirty: false, dirtyWorkouts: false, lastSync: '' });
const DIRTY = { loads: 'dirty', workouts: 'dirtyWorkouts' };

function read() {
  try {
    return { ...defaults(), ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return defaults();
  }
}
let cfg = read();
const save = () => localStorage.setItem(KEY, JSON.stringify(cfg));

function b64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin);
}

async function gh(path, { method = 'GET', body, token = cfg.token } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, data };
}

// 把 HTTP 狀態碼翻成看得懂的原因
function why(what, status) {
  if (status === 401) return 'token 不對或已過期';
  if (status === 403 || status === 404) return `token 沒有這個 repo 的寫入權限（${what}，${status}）`;
  return `${what}失敗（${status}）`;
}

const repoPath = (r = cfg.repo) => `/repos/${r.split('/').map(encodeURIComponent).join('/')}`;

/** 分支不存在就從預設分支切一條出來 */
async function ensureBranch() {
  const ref = await gh(`${repoPath()}/git/ref/heads/${encodeURIComponent(cfg.branch)}`);
  if (ref.ok) return;
  if (ref.status !== 404) throw new Error(why('讀分支', ref.status));
  const repo = await gh(repoPath());
  if (!repo.ok) throw new Error(why("讀 repo", repo.status));
  const base = await gh(`${repoPath()}/git/ref/heads/${encodeURIComponent(repo.data.default_branch)}`);
  if (!base.ok) throw new Error(why('讀預設分支', base.status));
  const made = await gh(`${repoPath()}/git/refs`, {
    method: 'POST',
    body: { ref: `refs/heads/${cfg.branch}`, sha: base.data.object.sha },
  });
  if (!made.ok && made.status !== 422) throw new Error(why('建立分支', made.status));
}

async function putFile({ path, label }, text) {
  const url = `${repoPath()}/contents/${path}`;
  const cur = await gh(`${url}?ref=${encodeURIComponent(cfg.branch)}`);
  if (!cur.ok && cur.status !== 404) throw new Error(why('讀紀錄檔', cur.status));
  const res = await gh(url, {
    method: 'PUT',
    body: {
      message: `log: ${label} ${new Date().toISOString().slice(0, 10)}`,
      content: b64(text),
      branch: cfg.branch,
      ...(cur.ok ? { sha: cur.data.sha } : {}),
    },
  });
  if (!res.ok) throw new Error(why('寫入', res.status));
}

let timer = null;
let running = false;
const sources = {};
const rev = { loads: 0, workouts: 0 };   // 每次變動加一，用來發現「上傳途中又有新紀錄」
const pending = () => Object.keys(FILES).filter((k) => cfg[DIRTY[k]]);

function schedule() {
  clearTimeout(timer);
  timer = setTimeout(() => sync.flush().catch(() => {}), 5000);
}

export const sync = {
  get configured() {
    return !!(cfg.token && cfg.repo && cfg.branch);
  },
  get settings() {
    return { repo: cfg.repo, branch: cfg.branch, hasToken: !!cfg.token, lastSync: cfg.lastSync, dirty: pending().length > 0 };
  },

  /** 告訴同步模組怎麼拿到某一份紀錄的內容；fn 回 null 代表沒東西可傳 */
  source(name, fn) {
    sources[name] = fn;
  },

  /** 存設定並實際試寫一次；成功回 null，失敗回錯誤訊息 */
  async configure({ token, repo, branch }) {
    const next = { ...cfg, repo: repo.trim(), branch: branch.trim() || 'training-log' };
    if (token) next.token = token.trim();
    if (!/^[\w.-]+\/[\w.-]+$/.test(next.repo)) return 'repo 格式要像 帳號/repo名稱';
    if (!next.token) return '還沒有填 token';
    const prev = cfg;
    cfg = next;
    try {
      await this.flush(true);
      save();
      return null;
    } catch (err) {
      cfg = prev;
      save();          // flush 途中可能已經存過新設定，存回原本的
      return err.message;
    }
  },

  clear() {
    cfg = { ...defaults(), repo: cfg.repo, branch: cfg.branch };
    save();
  },

  /** 紀錄有變動：標記待同步，停手 5 秒後再傳，免得每改一格就 commit 一次 */
  markDirty(name) {
    cfg[DIRTY[name]] = true;
    rev[name]++;
    save();
    if (this.configured) schedule();
  },

  /** 有待同步的就傳；force 時不管 dirty 都傳（設定時用來測試） */
  async flush(force = false) {
    if (!this.configured || running || (!force && !pending().length)) return;
    clearTimeout(timer);
    running = true;
    try {
      await ensureBranch();
      for (const name of force ? Object.keys(FILES) : pending()) {
        const sent = rev[name];
        const text = sources[name]?.();
        if (text) await putFile(FILES[name], text);
        if (rev[name] === sent) cfg[DIRTY[name]] = false;
        save();
      }
      cfg.lastSync = new Date().toISOString();
      save();
      if (pending().length) schedule();   // 上傳途中又記了新的，等一下再傳
    } finally {
      running = false;
    }
  },
};
