/*
 * A minimal GitHub REST client that runs in the browser (api.github.com allows CORS).
 * Commits use the Git Data API (blob → tree → commit → ref), so one sync is one commit
 * that can touch several files, and files up to GitHub's 100 MB limit work.
 */

export interface GitHubConfig {
  token: string;
  owner: string;
  repo: string;
  branch: string;
}

export class GitHubError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export interface CommitInfo {
  sha: string;
  message: string;
  date: string;
  author: string;
}

// ---------- base64 that handles UTF-8 and large inputs ----------

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64.replace(/\s/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const textToBase64 = (s: string) => bytesToBase64(new TextEncoder().encode(s));

const encPath = (p: string) => p.split('/').map(encodeURIComponent).join('/');

export class GitHub {
  constructor(readonly cfg: GitHubConfig) {}

  private get repoPath() {
    return `/repos/${encodeURIComponent(this.cfg.owner)}/${encodeURIComponent(this.cfg.repo)}`;
  }

  async req<T = any>(method: string, path: string, body?: unknown, accept = 'application/vnd.github+json'): Promise<T> {
    const res = await fetch(`https://api.github.com${path}`, {
      method,
      headers: {
        Accept: accept,
        Authorization: `Bearer ${this.cfg.token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    if (!res.ok) {
      let msg = res.statusText;
      try {
        msg = (await res.json()).message || msg;
      } catch {
        /* not json */
      }
      throw new GitHubError(msg, res.status);
    }
    if (res.status === 204) return undefined as T;
    return accept.includes('raw') ? ((await res.text()) as T) : res.json();
  }

  getUser(): Promise<{ login: string }> {
    return this.req('GET', '/user');
  }

  getRepo(): Promise<{ default_branch: string; private: boolean; permissions?: { push?: boolean }; html_url: string }> {
    return this.req('GET', this.repoPath);
  }

  createRepo(): Promise<{ default_branch: string; permissions?: { push?: boolean } }> {
    return this.req('POST', '/user/repos', {
      name: this.cfg.repo,
      private: true,
      auto_init: true,
      description: 'My Lawha whiteboards',
    });
  }

  /** Raw file text at a ref (branch or commit), or null if it does not exist. */
  async readFile(path: string, ref = this.cfg.branch): Promise<string | null> {
    try {
      return await this.req<string>(
        'GET',
        `${this.repoPath}/contents/${encPath(path)}?ref=${encodeURIComponent(ref)}`,
        undefined,
        'application/vnd.github.raw+json',
      );
    } catch (e) {
      if (e instanceof GitHubError && e.status === 404) return null;
      throw e;
    }
  }

  /** Lists file names in a folder of the branch ([] if the folder does not exist). */
  async listDir(path: string): Promise<string[]> {
    try {
      const items = await this.req<{ name: string; type: string }[]>(
        'GET',
        `${this.repoPath}/contents/${encPath(path)}?ref=${encodeURIComponent(this.cfg.branch)}`,
      );
      return items.filter((i) => i.type === 'file').map((i) => i.name);
    } catch (e) {
      if (e instanceof GitHubError && e.status === 404) return [];
      throw e;
    }
  }

  /** Commits on the branch that touched `path`, newest first. */
  async commitsFor(path: string, perPage = 30): Promise<CommitInfo[]> {
    try {
      const list = await this.req<any[]>(
        'GET',
        `${this.repoPath}/commits?path=${encodeURIComponent(path)}&sha=${encodeURIComponent(this.cfg.branch)}&per_page=${perPage}`,
      );
      return list.map((c) => ({
        sha: c.sha,
        message: c.commit?.message ?? '',
        date: c.commit?.author?.date ?? c.commit?.committer?.date ?? '',
        author: c.author?.login ?? c.commit?.author?.name ?? '',
      }));
    } catch (e) {
      // 409: empty repository
      if (e instanceof GitHubError && (e.status === 404 || e.status === 409)) return [];
      throw e;
    }
  }

  private async headCommit(): Promise<string | null> {
    try {
      const ref = await this.req('GET', `${this.repoPath}/git/ref/heads/${encPath(this.cfg.branch)}`);
      return ref.object.sha;
    } catch (e) {
      if (e instanceof GitHubError && (e.status === 404 || e.status === 409)) return null;
      throw e;
    }
  }

  /** An empty repository has no branch yet; the Contents API can create the first commit. */
  private async initialize() {
    await this.req('PUT', `${this.repoPath}/contents/README.md`, {
      message: 'Initialize Lawha boards',
      content: textToBase64('# My Lawha boards\n\nWhiteboards saved from Lawha. Each board is a file in `boards/`.\n'),
      branch: this.cfg.branch,
    });
  }

  /** Writes several files in one commit on the branch. Returns the new commit sha. */
  async commitFiles(files: { path: string; content: string }[], message: string): Promise<string> {
    let parent = await this.headCommit();
    if (!parent) {
      await this.initialize();
      parent = await this.headCommit();
      if (!parent) throw new GitHubError(`Branch "${this.cfg.branch}" not found`, 404);
    }
    const parentCommit = await this.req('GET', `${this.repoPath}/git/commits/${parent}`);
    const blobs = await Promise.all(
      files.map((f) =>
        this.req<{ sha: string }>('POST', `${this.repoPath}/git/blobs`, { content: textToBase64(f.content), encoding: 'base64' }),
      ),
    );
    const tree = await this.req<{ sha: string }>('POST', `${this.repoPath}/git/trees`, {
      base_tree: parentCommit.tree.sha,
      tree: files.map((f, i) => ({ path: f.path, mode: '100644', type: 'blob', sha: blobs[i].sha })),
    });
    const commit = await this.req<{ sha: string }>('POST', `${this.repoPath}/git/commits`, {
      message,
      tree: tree.sha,
      parents: [parent],
    });
    // fast-forward only: if someone else pushed meanwhile this fails with 422 and the caller retries
    await this.req('PATCH', `${this.repoPath}/git/refs/heads/${encPath(this.cfg.branch)}`, { sha: commit.sha, force: false });
    return commit.sha;
  }
}
